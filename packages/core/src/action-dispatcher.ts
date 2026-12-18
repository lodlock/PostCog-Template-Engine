import {
  ActionBindingSpec,
  ComponentNodeSpec,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogUiDefinition,
  PostCogUserCustomization,
  SelectOptionSpec,
  STABLE_ID_PATTERN,
} from '@postcog/schemas';
import { AppStateMap } from './conditions';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn } from './safe-lookup';
import { FieldValidationError, validateScreenFields } from './form-validator';
import { ResolvedNode, ResolvedPresentationTree, resolvePresentationTree } from './presentation-resolver';

export interface DispatchedActionRequest {
  actionId: string;
  uiId: string;
  sourceNodeId: string;
  screenId: string;
  profileId: string;
  mode: 'standalone' | 'hosted';
  staticParams: Record<string, JsonPrimitive>;
  state: Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;
}

export type ActionHandler = (request: DispatchedActionRequest) => unknown | Promise<unknown>;

export interface ActionRegistry {
  register: (actionId: string, handler: ActionHandler) => void;
  unregister: (actionId: string) => void;
  has: (actionId: string) => boolean;
  get: (actionId: string) => ActionHandler | undefined;
  listIds: () => string[];
}

const ACTION_ID_REGEX = new RegExp(STABLE_ID_PATTERN);

export function createActionRegistry(initial?: Record<string, ActionHandler>): ActionRegistry {
  const handlers = new Map<string, ActionHandler>();
  if (initial) {
    for (const [id, fn] of Object.entries(initial)) {
      if (ACTION_ID_REGEX.test(id)) {
        handlers.set(id, fn);
      }
    }
  }

  return {
    register(actionId, handler) {
      if (!ACTION_ID_REGEX.test(actionId)) {
        throw new Error(`Invalid action identifier "${actionId}".`);
      }
      handlers.set(actionId, handler);
    },
    unregister(actionId) {
      handlers.delete(actionId);
    },
    has(actionId) {
      return handlers.has(actionId);
    },
    get(actionId) {
      return handlers.get(actionId);
    },
    listIds() {
      return Array.from(handlers.keys());
    },
  };
}

/**
 * Host prefix policy with namespace-segment boundaries (PTE-AUD-018): prefix "music" allows
 * "music" and "music.generate" but not "musicx.delete". A prefix ending in "." allows only
 * actions inside that namespace.
 */
export function isActionAllowedByHostPolicy(
  actionId: string,
  allowedPrefixes: string[] | undefined
): boolean {
  if (!allowedPrefixes) {
    return true;
  }
  return allowedPrefixes.some((prefix) => {
    if (prefix.length === 0) return false;
    if (prefix.endsWith('.')) return actionId.startsWith(prefix) && actionId.length > prefix.length;
    return actionId === prefix || actionId.startsWith(`${prefix}.`);
  });
}

function collectSensitiveStateKeys(ui: PostCogUiDefinition): Set<string> {
  const keys = new Set<string>();
  const visit = (node: ComponentNodeSpec): void => {
    if (node.field?.sensitive && node.field.stateKey) {
      keys.add(node.field.stateKey);
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  for (const screen of ui.screens) {
    for (const child of screen.children) {
      visit(child);
    }
  }
  for (const [key, def] of Object.entries(ui.inputs ?? {})) {
    if (def.sensitive) keys.add(key);
  }
  return keys;
}

/**
 * Redacts sensitive fields for safe logging/telemetry summaries.
 */
export function redactSensitiveState(
  ui: PostCogUiDefinition,
  state: AppStateMap
): Record<string, JsonPrimitive | JsonPrimitive[] | undefined> {
  const sensitiveKeys = collectSensitiveStateKeys(ui);
  const output: Record<string, JsonPrimitive | JsonPrimitive[] | undefined> = {};
  for (const [key, value] of Object.entries(state)) {
    output[key] = sensitiveKeys.has(key) ? '[REDACTED]' : value;
  }
  return output;
}

export interface ConfirmationRequest {
  actionId: string;
  sourceNodeId: string;
  screenId: string;
  title: string;
  message: string;
  titleKey?: string;
  messageKey?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

/** Optional guard that refuses a second dispatch from the same control while one is in flight. */
export interface DispatchGuard {
  tryAcquire(key: string): boolean;
  release(key: string): void;
}

export function createDispatchGuard(): DispatchGuard {
  const active = new Set<string>();
  return {
    tryAcquire(key) {
      if (active.has(key)) return false;
      active.add(key);
      return true;
    },
    release(key) {
      active.delete(key);
    },
  };
}

export interface DispatchActionOptions {
  ui: PostCogUiDefinition;
  hostContext: PostCogHostContextData;
  /**
   * The tree the user acted on. It identifies the profile, definition and presentation
   * options; dispatch re-resolves a fresh snapshot from `state` and never trusts the tree's
   * values (ADR 0008).
   */
  resolvedTree: ResolvedPresentationTree;
  registry: ActionRegistry;
  /** Must match the source control's declared action; the declared binding is what runs. */
  binding: ActionBindingSpec;
  sourceNodeId: string;
  screenId: string;
  /** The current application state; the authoritative source of the snapshot. */
  state: AppStateMap;
  /** Customization to resolve the snapshot with; defaults to the one the tree used. */
  userCustomization?: PostCogUserCustomization;
  /** Runtime option lists used for validation (`field.optionsSource`). */
  optionSources?: Record<string, SelectOptionSpec[]>;
  /**
   * Asks the user to confirm an action with `confirmationRequired`. When the action requires
   * confirmation and neither `confirm` nor `confirmed: true` is supplied, dispatch fails closed.
   */
  confirm?: (request: ConfirmationRequest) => boolean | Promise<boolean>;
  /** Set when the UI already obtained confirmation for exactly this dispatch. */
  confirmed?: boolean;
  /** Called after any await; dispatch is refused if the active profile changed meanwhile. */
  getCurrentProfileId?: () => string;
  /** Refuses a concurrent dispatch from the same control. */
  guard?: DispatchGuard;
  /** Receives the raw handler error for host-side logging. It is never put in diagnostics. */
  onHandlerError?: (error: unknown, context: { actionId: string; sourceNodeId: string }) => void;
}

export interface ActionDispatchResult {
  dispatched: boolean;
  result?: unknown;
  validationErrors?: FieldValidationError[];
  /** Set when dispatch stopped because confirmation is required and was not obtained. */
  confirmationRequired?: ConfirmationRequest;
  /** Sanitized failure details when the handler threw or rejected. */
  error?: { kind: 'handler-error'; code?: string };
  diagnostics: PteDiagnostic[];
}

const ERROR_CODE_REGEX = /^[A-Z][A-Z0-9_]{0,63}$/;

function findResolvedNode(nodes: ResolvedNode[], id: string): ResolvedNode | undefined {
  for (const node of nodes) {
    if (node.spec.id === id) return node;
    const found = findResolvedNode(node.children, id);
    if (found) return found;
  }
  return undefined;
}

function refuse(
  diagnostics: PteDiagnostic[],
  code: Parameters<typeof createDiagnostic>[0],
  path: string,
  message: string,
  extra: Partial<ActionDispatchResult> = {}
): ActionDispatchResult {
  diagnostics.push(createDiagnostic(code, 'error', path, message));
  return { dispatched: false, diagnostics, ...extra };
}

function checkCapabilities(
  caps: string[],
  hostContext: PostCogHostContextData,
  sourceNodeId: string,
  diagnostics: PteDiagnostic[]
): ActionDispatchResult | undefined {
  for (const cap of caps) {
    const grant = getOwn(hostContext.capabilities, cap);
    if (!grant || !grant.supported) {
      return refuse(
        diagnostics,
        'CAPABILITY_MISSING',
        `$.node(${sourceNodeId}).action.requiredCapabilities`,
        `Required capability "${cap}" is not supported in this runtime.`
      );
    }
    if (!grant.authorized) {
      return refuse(
        diagnostics,
        'CAPABILITY_UNAUTHORIZED',
        `$.node(${sourceNodeId}).action.requiredCapabilities`,
        `Required capability "${cap}" is not authorized for profile "${hostContext.profileId}".`
      );
    }
  }
  return undefined;
}

/**
 * Dispatches a declarative action (ADR 0008). In order:
 * 1. the action id is well formed, allowed by host policy (segment boundaries), its
 *    capabilities are granted and a handler is registered;
 * 2. the tree belongs to this profile and definition (no stale dispatch);
 * 3. a fresh snapshot is resolved from `state`; the source control must exist there, declare
 *    this action, and be visible, relevant, enabled and not degraded on a screen that is not
 *    blocked; header actions require the shell to be rendered;
 * 4. capabilities are re-checked and, when requested, the snapshot is validated;
 * 5. required confirmation is obtained or dispatch fails closed;
 * 6. the handler receives exactly the snapshot; errors come back structured and sanitized.
 *
 * PTE only gates presentation-level intent. The host remains the authority for business
 * logic and permissions and must re-check them inside the handler.
 */
export async function dispatchDeclarativeAction(
  options: DispatchActionOptions
): Promise<ActionDispatchResult> {
  const { ui, hostContext, resolvedTree, registry, binding, sourceNodeId, screenId, state } = options;
  const diagnostics: PteDiagnostic[] = [];

  if (!ACTION_ID_REGEX.test(binding.actionId)) {
    return refuse(diagnostics, 'ACTION_BLOCKED_BY_HOST_POLICY', `$.node(${sourceNodeId}).action.actionId`, 'Invalid action identifier.');
  }

  if (!isActionAllowedByHostPolicy(binding.actionId, hostContext.policy.allowedActionPrefixes)) {
    return refuse(
      diagnostics,
      'ACTION_BLOCKED_BY_HOST_POLICY',
      `$.node(${sourceNodeId}).action`,
      `Action "${binding.actionId}" is blocked by host allowedActionPrefixes policy.`
    );
  }

  const callerCaps = checkCapabilities(binding.requiredCapabilities ?? [], hostContext, sourceNodeId, diagnostics);
  if (callerCaps) return callerCaps;

  const handler = registry.get(binding.actionId);
  if (!handler) {
    return refuse(
      diagnostics,
      'ACTION_NOT_REGISTERED',
      `$.node(${sourceNodeId}).action`,
      `No application handler registered for action "${binding.actionId}".`
    );
  }

  if (resolvedTree.profileId !== hostContext.profileId || resolvedTree.uiId !== ui.id) {
    return refuse(
      diagnostics,
      'STALE_DISPATCH',
      `$.node(${sourceNodeId})`,
      'The presentation this action came from belongs to another profile or definition; it was not dispatched.'
    );
  }

  // Fresh snapshot: the same presentation inputs, the current state.
  const snapshot = resolvePresentationTree({
    ui,
    hostContext,
    userCustomization: options.userCustomization ?? resolvedTree.resolvedWith?.userCustomization,
    sessionCollapsedState: resolvedTree.resolvedWith?.sessionCollapsedState,
    revealNodeIds: resolvedTree.resolvedWith?.revealNodeIds,
    state,
    activeScreenId: screenId,
    optionSources: options.optionSources ?? resolvedTree.optionSources,
  });

  if (!snapshot.availability.available) {
    return refuse(
      diagnostics,
      'UI_UNAVAILABLE',
      '$.requiredCapabilities',
      'The definition requires capabilities this host does not grant; its actions are unavailable.'
    );
  }

  // Locate the declared binding of the source control.
  let declared: ActionBindingSpec | undefined;
  const headerAction = (ui.shell?.headerActions ?? []).find((h) => h.id === sourceNodeId);
  if (headerAction) {
    if (!snapshot.renderShell) {
      return refuse(diagnostics, 'ACTION_SOURCE_UNAVAILABLE', `$.shell.headerActions(${sourceNodeId})`, 'The shell is not rendered, so its header actions are unavailable.');
    }
    declared = headerAction.action;
  } else {
    const screen = snapshot.screens.find((s) => s.spec.id === screenId);
    const node = screen ? findResolvedNode(screen.children, sourceNodeId) : undefined;
    if (!screen || !node) {
      return refuse(diagnostics, 'ACTION_SOURCE_NOT_FOUND', `$.node(${sourceNodeId})`, 'The control this action came from does not exist on this screen.');
    }
    if (!screen.visible) {
      return refuse(diagnostics, 'ACTION_SOURCE_UNAVAILABLE', `$.screen(${screenId})`, 'The screen is not available in the current presentation.');
    }
    if (screen.blockingNodeIds.length > 0) {
      return refuse(
        diagnostics,
        'SCREEN_DEGRADED',
        `$.screen(${screenId})`,
        `The screen cannot operate: required element(s) ${screen.blockingNodeIds.join(', ')} are unavailable.`
      );
    }
    if (node.degraded) {
      return refuse(diagnostics, 'ACTION_SOURCE_UNAVAILABLE', `$.node(${sourceNodeId})`, 'The control is not supported by this engine and cannot act.');
    }
    if (!node.visible || !node.relevant) {
      return refuse(diagnostics, 'ACTION_SOURCE_UNAVAILABLE', `$.node(${sourceNodeId})`, 'The control is not visible in the current presentation.');
    }
    if (!node.enabled) {
      if (node.disabledByReason === 'capability-unsupported' || node.disabledByReason === 'capability-unauthorized') {
        const capRefusal = checkCapabilities(node.spec.action?.requiredCapabilities ?? [], hostContext, sourceNodeId, diagnostics);
        if (capRefusal) return capRefusal;
      }
      return refuse(diagnostics, 'ACTION_SOURCE_DISABLED', `$.node(${sourceNodeId})`, 'The control is disabled.');
    }
    declared = node.spec.action;
  }

  if (!declared || declared.actionId !== binding.actionId) {
    return refuse(
      diagnostics,
      'ACTION_SOURCE_MISMATCH',
      `$.node(${sourceNodeId}).action`,
      'The requested action is not the action declared by its source control.'
    );
  }

  const declaredCaps = checkCapabilities(declared.requiredCapabilities ?? [], hostContext, sourceNodeId, diagnostics);
  if (declaredCaps) return declaredCaps;

  if (declared.validateScreenBeforeDispatch && !headerAction) {
    const validation = validateScreenFields(ui, screenId, state, snapshot);
    if (!validation.valid) {
      return refuse(
        diagnostics,
        'VALIDATION_FAILED',
        `$.screen(${screenId})`,
        `Screen validation failed with ${validation.errors.length} error(s).`,
        { validationErrors: validation.errors }
      );
    }
  }

  const guardKey = `${ui.id}#${sourceNodeId}`;
  if (options.guard && !options.guard.tryAcquire(guardKey)) {
    return refuse(diagnostics, 'ACTION_IN_FLIGHT', `$.node(${sourceNodeId})`, 'This action is already running.');
  }

  try {
    if (declared.confirmationRequired) {
      const c = declared.confirmationRequired;
      const confirmation: ConfirmationRequest = {
        actionId: declared.actionId,
        sourceNodeId,
        screenId,
        title: c.title,
        message: c.message,
        titleKey: c.titleKey,
        messageKey: c.messageKey,
        confirmLabel: c.confirmLabel,
        cancelLabel: c.cancelLabel,
      };
      let approved = options.confirmed === true;
      if (!approved && options.confirm) {
        try {
          approved = (await options.confirm(confirmation)) === true;
        } catch {
          approved = false;
        }
        if (!approved) {
          return refuse(diagnostics, 'ACTION_NOT_CONFIRMED', `$.node(${sourceNodeId})`, 'The action was not confirmed.');
        }
      }
      if (!approved) {
        return refuse(
          diagnostics,
          'CONFIRMATION_REQUIRED',
          `$.node(${sourceNodeId})`,
          'This action requires confirmation and no confirmation step is available.',
          { confirmationRequired: confirmation }
        );
      }
    }

    if (options.getCurrentProfileId && options.getCurrentProfileId() !== hostContext.profileId) {
      return refuse(diagnostics, 'STALE_DISPATCH', `$.node(${sourceNodeId})`, 'The active profile changed before the action ran; it was not dispatched.');
    }

    const request: DispatchedActionRequest = {
      actionId: declared.actionId,
      uiId: ui.id,
      sourceNodeId,
      screenId,
      profileId: hostContext.profileId,
      mode: hostContext.mode,
      staticParams: { ...(declared.staticParams ?? {}) },
      state: { ...snapshot.effectiveSubmissionState },
    };

    let result: unknown;
    try {
      result = await handler(request);
    } catch (error) {
      options.onHandlerError?.(error, { actionId: declared.actionId, sourceNodeId });
      const rawCode = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
      const code = typeof rawCode === 'string' && ERROR_CODE_REGEX.test(rawCode) ? rawCode : undefined;
      return refuse(
        diagnostics,
        'ACTION_HANDLER_FAILED',
        `$.node(${sourceNodeId}).action`,
        `The handler for "${declared.actionId}" failed${code ? ` (${code})` : ''}.`,
        { error: { kind: 'handler-error', ...(code ? { code } : {}) } }
      );
    }
    return { dispatched: true, result, diagnostics };
  } finally {
    options.guard?.release(guardKey);
  }
}
