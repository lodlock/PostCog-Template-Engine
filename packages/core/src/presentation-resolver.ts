import {
  ComponentNodeSpec,
  HiddenValuePolicy,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PresentationLevel,
  PresentationMode,
  ProtectedReason,
  ScreenNodeSpec,
  TabItemSpec,
} from '@postcog/schemas';
import { AppStateMap, evaluateCondition } from './conditions';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn, hasOwn } from './safe-lookup';

export interface ResolvedNode {
  spec: ComponentNodeSpec;
  visible: boolean;
  hiddenByReason?:
    | 'presentation-mode'
    | 'condition'
    | 'capability-unsupported'
    | 'capability-unauthorized'
    | 'user-hidden';
  enabled: boolean;
  disabledByReason?: 'condition' | 'capability-unsupported' | 'capability-unauthorized';
  collapsed: boolean;
  protectedFromHiding: boolean;
  protectedReason?: ProtectedReason;
  missingCapabilities: string[];
  unauthorizedCapabilities: string[];
  boundValue?: JsonPrimitive | JsonPrimitive[];
  resolvedText?: string;
  resolvedStatusTone?: 'idle' | 'running' | 'success' | 'warning' | 'danger';
  children: ResolvedNode[];
}

export interface ResolvedScreen {
  spec: ScreenNodeSpec;
  visible: boolean;
  children: ResolvedNode[];
}

export interface ResolvedPresentationTree {
  uiId: string;
  mode: 'standalone' | 'hosted';
  renderShell: boolean;
  presentationMode: PresentationMode;
  activeScreenId: string;
  visibleTabs: TabItemSpec[];
  screens: ResolvedScreen[];
  activeScreen?: ResolvedScreen;
  effectiveSubmissionState: Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;
  diagnostics: PteDiagnostic[];
}

export interface ResolvePresentationOptions {
  ui: PostCogUiDefinition;
  hostContext: PostCogHostContextData;
  userCustomization?: PostCogUserCustomization;
  state: AppStateMap;
  activeScreenId?: string;
  sessionCollapsedState?: Record<string, boolean>;
}

const MODE_RANK: Record<PresentationMode, number> = {
  basic: 1,
  standard: 2,
  advanced: 3,
};

function isPresentationLevelVisible(
  level: PresentationLevel | undefined,
  visibleInModes: PresentationMode[] | undefined,
  activeMode: PresentationMode
): boolean {
  if (visibleInModes && visibleInModes.length > 0) {
    return visibleInModes.includes(activeMode);
  }
  if (!level || level === 'always') {
    return true;
  }
  return MODE_RANK[activeMode] >= MODE_RANK[level];
}

function getProtectedReason(node: ComponentNodeSpec): ProtectedReason | undefined {
  if (node.customization?.protectedReason) {
    return node.customization.protectedReason;
  }
  if (node.field?.required) {
    return 'required-control';
  }
  return undefined;
}

function isProtectedFromHiding(node: ComponentNodeSpec): boolean {
  if (getProtectedReason(node) !== undefined) {
    return true;
  }
  // Controls/sections are protected unless explicitly marked hideable: true
  return node.customization?.hideable !== true;
}

interface MergedUserUiPrefs {
  presentationMode?: PresentationMode;
  defaultLandingScreenId?: string;
  hiddenSet: Set<string>;
  shownSet: Set<string>;
  collapsedSet: Set<string>;
  expandedSet: Set<string>;
  sectionOrder: Map<string, string[]>;
}

function mergeUserUiPreferences(
  ui: PostCogUiDefinition,
  hostContext: PostCogHostContextData,
  userCustomization: PostCogUserCustomization | undefined,
  diagnostics: PteDiagnostic[]
): MergedUserUiPrefs {
  const hiddenSet = new Set<string>();
  const shownSet = new Set<string>();
  const collapsedSet = new Set<string>();
  const expandedSet = new Set<string>();
  const sectionOrder = new Map<string, string[]>();

  if (!userCustomization) {
    return { hiddenSet, shownSet, collapsedSet, expandedSet, sectionOrder };
  }

  if (userCustomization.profileId !== hostContext.profileId) {
    diagnostics.push(
      createDiagnostic(
        'PROFILE_SCOPE_MISMATCH',
        'warning',
        '$.userCustomization.profileId',
        `Ignored UI preferences for profile "${userCustomization.profileId}"; active profile is "${hostContext.profileId}".`
      )
    );
    return { hiddenSet, shownSet, collapsedSet, expandedSet, sectionOrder };
  }

  const scopes = [
    userCustomization.global,
    ui.appId ? getOwn(userCustomization.applications, ui.appId) : undefined,
    ui.moduleId ? getOwn(userCustomization.modules, ui.moduleId) : undefined,
    getOwn(userCustomization.applications, ui.id),
    getOwn(userCustomization.modules, ui.id),
  ];

  let presentationMode: PresentationMode | undefined;
  let defaultLandingScreenId: string | undefined;

  for (const scope of scopes) {
    if (!scope) continue;
    if (scope.presentationMode) {
      presentationMode = scope.presentationMode;
    }
    if (scope.defaultLandingScreenId) {
      defaultLandingScreenId = scope.defaultLandingScreenId;
    }
    for (const id of scope.hiddenNodeIds ?? []) {
      shownSet.delete(id);
      hiddenSet.add(id);
    }
    for (const id of scope.shownNodeIds ?? []) {
      hiddenSet.delete(id);
      shownSet.add(id);
    }
    for (const id of scope.collapsedPanelIds ?? []) {
      expandedSet.delete(id);
      collapsedSet.add(id);
    }
    for (const id of scope.expandedPanelIds ?? []) {
      collapsedSet.delete(id);
      expandedSet.add(id);
    }
    if (scope.sectionOrder) {
      for (const [containerId, order] of Object.entries(scope.sectionOrder)) {
        if (Array.isArray(order)) {
          sectionOrder.set(containerId, [...order]);
        }
      }
    }
  }

  return {
    presentationMode,
    defaultLandingScreenId,
    hiddenSet,
    shownSet,
    collapsedSet,
    expandedSet,
    sectionOrder,
  };
}

function reorderChildrenIfPermitted(
  containerId: string,
  children: ComponentNodeSpec[],
  requestedOrder: string[] | undefined,
  allowReordering: boolean
): ComponentNodeSpec[] {
  if (!requestedOrder || requestedOrder.length === 0 || !allowReordering) {
    return children;
  }

  const reorderableIndices: number[] = [];
  const reorderableNodes = new Map<string, ComponentNodeSpec>();

  children.forEach((child, idx) => {
    if (child.customization?.reorderable === true) {
      reorderableIndices.push(idx);
      reorderableNodes.set(child.id, child);
    }
  });

  if (reorderableIndices.length <= 1) {
    return children;
  }

  const orderedReorderables: ComponentNodeSpec[] = [];
  const placed = new Set<string>();

  for (const id of requestedOrder) {
    const match = reorderableNodes.get(id);
    if (match && !placed.has(id)) {
      orderedReorderables.push(match);
      placed.add(id);
    }
  }

  for (const child of children) {
    if (child.customization?.reorderable === true && !placed.has(child.id)) {
      orderedReorderables.push(child);
      placed.add(child.id);
    }
  }

  const result = [...children];
  reorderableIndices.forEach((slotIdx, orderIdx) => {
    const replacement = orderedReorderables[orderIdx];
    if (replacement) {
      result[slotIdx] = replacement;
    }
  });

  void containerId;
  return result;
}

export function resolvePresentationTree(options: ResolvePresentationOptions): ResolvedPresentationTree {
  const { ui, hostContext, state, sessionCollapsedState } = options;
  const diagnostics: PteDiagnostic[] = [];

  const renderShell =
    hostContext.mode === 'standalone'
      ? hostContext.policy.renderModuleShell !== false
      : hostContext.policy.renderModuleShell === true;

  const userPrefs = mergeUserUiPreferences(ui, hostContext, options.userCustomization, diagnostics);

  const allowModeSwitch =
    (hostContext.policy.allowUserModeSwitch ?? true) && (ui.customizationPolicy?.allowModeSwitch ?? true);
  const allowFieldHiding = hostContext.policy.allowUserFieldHiding ?? true;
  const allowReordering =
    (hostContext.policy.allowUserSectionReordering ?? true) &&
    (ui.customizationPolicy?.allowSectionReordering ?? true);

  let presentationMode: PresentationMode = ui.defaults?.presentationMode ?? 'standard';
  if (userPrefs.presentationMode) {
    if (allowModeSwitch) {
      presentationMode = userPrefs.presentationMode;
    } else {
      diagnostics.push(
        createDiagnostic(
          'CUSTOMIZATION_BLOCKED_BY_POLICY',
          'warning',
          '$.userCustomization.presentationMode',
          'User presentation mode switch is blocked by policy.'
        )
      );
    }
  }

  const effectiveSubmissionState: Record<string, JsonPrimitive | JsonPrimitive[] | undefined> = {
    ...state,
  };
  const stateDefaults = ui.defaults?.stateDefaults ?? {};

  const resolveNode = (node: ComponentNodeSpec, parentVisible: boolean): ResolvedNode => {
    const missingCapabilities: string[] = [];
    const unauthorizedCapabilities: string[] = [];

    for (const cap of node.requiredCapabilities ?? []) {
      const grant = getOwn(hostContext.capabilities, cap);
      if (!grant || !grant.supported) {
        missingCapabilities.push(cap);
      } else if (!grant.authorized) {
        unauthorizedCapabilities.push(cap);
      }
    }

    const protectedReason = getProtectedReason(node);
    const protectedFromHiding = isProtectedFromHiding(node);

    let visible = parentVisible;
    let hiddenByReason: ResolvedNode['hiddenByReason'];

    if (visible && !isPresentationLevelVisible(node.presentationLevel, node.visibleInModes, presentationMode)) {
      visible = false;
      hiddenByReason = 'presentation-mode';
    }

    if (visible && missingCapabilities.length > 0) {
      visible = false;
      hiddenByReason = 'capability-unsupported';
    } else if (visible && unauthorizedCapabilities.length > 0) {
      visible = false;
      hiddenByReason = 'capability-unauthorized';
    }

    if (visible && node.visibility && !evaluateCondition(node.visibility, state, hostContext.capabilities)) {
      visible = false;
      hiddenByReason = 'condition';
    }

    if (visible && userPrefs.hiddenSet.has(node.id)) {
      if (!allowFieldHiding) {
        diagnostics.push(
          createDiagnostic(
            'CUSTOMIZATION_BLOCKED_BY_POLICY',
            'warning',
            `$.userCustomization.hiddenNodeIds(${node.id})`,
            `User request to hide "${node.id}" was blocked by host policy.`
          )
        );
      } else if (protectedFromHiding) {
        diagnostics.push(
          createDiagnostic(
            'CUSTOMIZATION_BLOCKED_PROTECTED_NODE',
            'warning',
            `$.userCustomization.hiddenNodeIds(${node.id})`,
            `Protected node "${node.id}" (${protectedReason ?? 'non-hideable'}) cannot be hidden.`
          )
        );
      } else {
        visible = false;
        hiddenByReason = 'user-hidden';
      }
    }

    // Enabled state (separate from visibility)
    let enabled = true;
    let disabledByReason: ResolvedNode['disabledByReason'];

    const actionCaps = node.action?.requiredCapabilities ?? [];
    for (const cap of actionCaps) {
      const grant = getOwn(hostContext.capabilities, cap);
      if (!grant || !grant.supported) {
        enabled = false;
        disabledByReason = 'capability-unsupported';
        if (!missingCapabilities.includes(cap)) missingCapabilities.push(cap);
      } else if (!grant.authorized) {
        enabled = false;
        disabledByReason = 'capability-unauthorized';
        if (!unauthorizedCapabilities.includes(cap)) unauthorizedCapabilities.push(cap);
      }
    }

    if (enabled && node.enabledWhen && !evaluateCondition(node.enabledWhen, state, hostContext.capabilities)) {
      enabled = false;
      disabledByReason = 'condition';
    }

    // Collapsed state for collapsible panels
    let collapsed = node.customization?.defaultCollapsed ?? false;
    if (userPrefs.collapsedSet.has(node.id)) collapsed = true;
    if (userPrefs.expandedSet.has(node.id)) collapsed = false;
    if (sessionCollapsedState && hasOwn(sessionCollapsedState, node.id)) {
      collapsed = sessionCollapsedState[node.id] === true;
    }

    // Bound field value and hidden-value policy
    let boundValue: JsonPrimitive | JsonPrimitive[] | undefined;
    if (node.field?.stateKey) {
      boundValue = getOwn(state, node.field.stateKey);
      if (!visible) {
        const policy: HiddenValuePolicy = node.field.hiddenValuePolicy ?? 'preserve-and-validate';
        if (policy === 'omit-when-hidden') {
          delete effectiveSubmissionState[node.field.stateKey];
        } else if (policy === 'use-default-when-hidden') {
          effectiveSubmissionState[node.field.stateKey] = getOwn(stateDefaults, node.field.stateKey);
        } else {
          // preserve-and-validate / preserve-skip-optional keep existing state value
          effectiveSubmissionState[node.field.stateKey] = getOwn(state, node.field.stateKey);
        }
      }
    }

    let resolvedText = node.props?.text;
    if (node.props?.textBinding) {
      const bound = getOwn(state, node.props.textBinding);
      if (bound !== undefined && bound !== null) {
        resolvedText = Array.isArray(bound) ? bound.join(', ') : String(bound);
      }
    }

    let resolvedStatusTone = node.props?.statusTone;
    if (node.props?.statusToneBinding) {
      const toneVal = getOwn(state, node.props.statusToneBinding);
      if (
        toneVal === 'idle' ||
        toneVal === 'running' ||
        toneVal === 'success' ||
        toneVal === 'warning' ||
        toneVal === 'danger'
      ) {
        resolvedStatusTone = toneVal;
      }
    }

    const orderedChildren = reorderChildrenIfPermitted(
      node.id,
      node.children ?? [],
      userPrefs.sectionOrder.get(node.id),
      allowReordering
    );

    const children = orderedChildren.map((child) => resolveNode(child, visible));

    return {
      spec: node,
      visible,
      hiddenByReason,
      enabled,
      disabledByReason,
      collapsed,
      protectedFromHiding,
      protectedReason,
      missingCapabilities,
      unauthorizedCapabilities,
      boundValue,
      resolvedText,
      resolvedStatusTone,
      children,
    };
  };

  const resolvedScreens: ResolvedScreen[] = ui.screens.map((screen) => {
    const screenVisible = isPresentationLevelVisible(screen.presentationLevel, undefined, presentationMode);
    const orderedScreenChildren = reorderChildrenIfPermitted(
      screen.id,
      screen.children,
      userPrefs.sectionOrder.get(screen.id),
      allowReordering
    );
    return {
      spec: screen,
      visible: screenVisible,
      children: orderedScreenChildren.map((child) => resolveNode(child, screenVisible)),
    };
  });

  const screenMap = new Map(resolvedScreens.map((s) => [s.spec.id, s]));
  const requestedScreenId =
    options.activeScreenId ??
    userPrefs.defaultLandingScreenId ??
    ui.defaults?.defaultScreenId ??
    ui.screens[0]?.id;

  const activeScreen =
    (requestedScreenId ? screenMap.get(requestedScreenId) : undefined) ?? resolvedScreens[0];
  const activeScreenId = activeScreen?.spec.id ?? '';

  const visibleTabs = (ui.navigation?.tabs ?? []).filter((tab) =>
    isPresentationLevelVisible(tab.presentationLevel, undefined, presentationMode)
  );

  return {
    uiId: ui.id,
    mode: hostContext.mode,
    renderShell,
    presentationMode,
    activeScreenId,
    visibleTabs,
    screens: resolvedScreens,
    activeScreen,
    effectiveSubmissionState,
    diagnostics,
  };
}
