import {
  ActionBindingSpec,
  ComponentNodeSpec,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogUiDefinition,
  STABLE_ID_PATTERN,
} from '@postcog/schemas';
import { AppStateMap } from './conditions';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn } from './safe-lookup';
import { FieldValidationError, validateScreenFields } from './form-validator';
import { ResolvedPresentationTree } from './presentation-resolver';

export interface DispatchedActionRequest {
  actionId: string;
  sourceNodeId: string;
  screenId: string;
  profileId: string;
  mode: 'standalone' | 'hosted';
  staticParams: Record<string, JsonPrimitive>;
  state: Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;
}

export type ActionHandler = (request: DispatchedActionRequest) => unknown | Promise<unknown>;

export interface ActionDispatchResult {
  dispatched: boolean;
  result?: unknown;
  validationErrors?: FieldValidationError[];
  diagnostics: PteDiagnostic[];
}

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

function isActionAllowedByHostPolicy(
  actionId: string,
  allowedPrefixes: string[] | undefined
): boolean {
  if (!allowedPrefixes) {
    return true;
  }
  return allowedPrefixes.some((prefix) => actionId === prefix || actionId.startsWith(prefix));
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

export interface DispatchActionOptions {
  ui: PostCogUiDefinition;
  hostContext: PostCogHostContextData;
  resolvedTree: ResolvedPresentationTree;
  registry: ActionRegistry;
  binding: ActionBindingSpec;
  sourceNodeId: string;
  screenId: string;
  state: AppStateMap;
}

export async function dispatchDeclarativeAction(
  options: DispatchActionOptions
): Promise<ActionDispatchResult> {
  const { ui, hostContext, resolvedTree, registry, binding, sourceNodeId, screenId, state } = options;
  const diagnostics: PteDiagnostic[] = [];

  if (!ACTION_ID_REGEX.test(binding.actionId)) {
    diagnostics.push(
      createDiagnostic(
        'ACTION_BLOCKED_BY_HOST_POLICY',
        'error',
        `$.node(${sourceNodeId}).action.actionId`,
        `Invalid action identifier "${binding.actionId}".`
      )
    );
    return { dispatched: false, diagnostics };
  }

  if (!isActionAllowedByHostPolicy(binding.actionId, hostContext.policy.allowedActionPrefixes)) {
    diagnostics.push(
      createDiagnostic(
        'ACTION_BLOCKED_BY_HOST_POLICY',
        'error',
        `$.node(${sourceNodeId}).action`,
        `Action "${binding.actionId}" is blocked by host allowedActionPrefixes policy.`
      )
    );
    return { dispatched: false, diagnostics };
  }

  for (const cap of binding.requiredCapabilities ?? []) {
    const grant = getOwn(hostContext.capabilities, cap);
    if (!grant || !grant.supported) {
      diagnostics.push(
        createDiagnostic(
          'CAPABILITY_MISSING',
          'error',
          `$.node(${sourceNodeId}).action.requiredCapabilities`,
          `Required capability "${cap}" is not supported in this runtime.`
        )
      );
      return { dispatched: false, diagnostics };
    }
    if (!grant.authorized) {
      diagnostics.push(
        createDiagnostic(
          'CAPABILITY_UNAUTHORIZED',
          'error',
          `$.node(${sourceNodeId}).action.requiredCapabilities`,
          `Required capability "${cap}" is not authorized for profile "${hostContext.profileId}".`
        )
      );
      return { dispatched: false, diagnostics };
    }
  }

  if (binding.validateScreenBeforeDispatch) {
    const validation = validateScreenFields(ui, screenId, state, resolvedTree);
    if (!validation.valid) {
      diagnostics.push(
        createDiagnostic(
          'VALIDATION_FAILED',
          'error',
          `$.screen(${screenId})`,
          `Screen validation failed with ${validation.errors.length} error(s).`
        )
      );
      return {
        dispatched: false,
        validationErrors: validation.errors,
        diagnostics,
      };
    }
  }

  const handler = registry.get(binding.actionId);
  if (!handler) {
    diagnostics.push(
      createDiagnostic(
        'ACTION_NOT_REGISTERED',
        'error',
        `$.node(${sourceNodeId}).action`,
        `No application handler registered for action "${binding.actionId}".`
      )
    );
    return { dispatched: false, diagnostics };
  }

  const request: DispatchedActionRequest = {
    actionId: binding.actionId,
    sourceNodeId,
    screenId,
    profileId: hostContext.profileId,
    mode: hostContext.mode,
    staticParams: { ...(binding.staticParams ?? {}) },
    state: { ...resolvedTree.effectiveSubmissionState },
  };

  const result = await handler(request);
  return {
    dispatched: true,
    result,
    diagnostics,
  };
}
