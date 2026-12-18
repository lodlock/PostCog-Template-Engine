import {
  ComponentNodeSpec,
  HiddenValuePolicy,
  JsonPrimitive,
  SelectOptionSpec,
  PostCogHostContextData,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PresentationLevel,
  PresentationMode,
  ProtectedReason,
  ScreenNodeSpec,
  TabItemSpec,
} from '@postcog/schemas';
import { getDegradedInfo } from './compatibility';
import { AppStateMap, evaluateCondition } from './conditions';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import {
  buildEffectiveInputDefinitions,
  checkInputValue,
  collectFieldBindings,
  EffectiveInputDefinition,
  InputValue,
} from './inputs';
import { createTranslator, LocalizationOptions, Translator } from './localization';
import { getOwn, hasOwn } from './safe-lookup';

/** Localized display text of a node. Ids and values are never translated. */
export interface ResolvedNodeText {
  label?: string;
  placeholder?: string;
  helperText?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

/** A selectable option after runtime option sources and localization. */
export interface ResolvedOption {
  value: string;
  label: string;
  description?: string;
}

export interface ResolvedTabItem {
  id: string;
  label: string;
  screenId: string;
}

/** A navigation group exposed to the host (PTE-AUD-012). The host owns the outer navigation. */
export interface ResolvedNavigationGroup {
  id: string;
  label: string;
  /** Screens of the group visible in this presentation mode. */
  screenIds: string[];
  /** From the user's navigationPreferences.collapsedGroupIds. */
  collapsed: boolean;
}

export interface ResolvedTab extends TabItemSpec {
  /** Value of `badgeBinding` from state (numbers and non-empty strings only). */
  badge?: string | number;
}

/** Whether the definition can operate with the host's capabilities (root requiredCapabilities). */
export interface ResolvedAvailability {
  available: boolean;
  missingCapabilities: string[];
  unauthorizedCapabilities: string[];
}

export interface ResolvedShell {
  id: string;
  title: string;
  subtitle?: string;
  headerActions: Array<{ id: string; label: string; spec: NonNullable<NonNullable<PostCogUiDefinition['shell']>['headerActions']>[number] }>;
}

/**
 * Why a hidden node is hidden, as it matters for values (ADR 0007):
 * - irrelevant: declared applicability (`visibility`), unsupported or unauthorized capability.
 *   Its value is excluded from submission and it is never required.
 * - user: hidden by the user's customization. Its value stays relevant.
 * - presentation: hidden by presentation mode or `displayWhen`. Its value stays relevant.
 */
export type HiddenCategory = 'irrelevant' | 'user' | 'presentation';

export interface ResolvedNode {
  spec: ComponentNodeSpec;
  visible: boolean;
  /** The node's own reason. Descendants of a hidden node carry no own reason (see hiddenCategory). */
  hiddenByReason?:
    | 'presentation-mode'
    | 'display-condition'
    | 'condition'
    | 'capability-unsupported'
    | 'capability-unauthorized'
    | 'user-hidden';
  /** Own or inherited category when hidden; undefined when visible. */
  hiddenCategory?: HiddenCategory;
  /** False when the node (or an ancestor) is irrelevant to the current operation. */
  relevant: boolean;
  /** The node (or an ancestor) could not be understood; rendered as an unavailable fallback. */
  degraded: boolean;
  degradedReasons?: string[];
  /** Forced visible/expanded by `revealNodeIds` (validation recovery). */
  revealed: boolean;
  enabled: boolean;
  /** 1.1: `field.readOnly` — shown and announced, not editable by the user. */
  readOnly?: boolean;
  disabledByReason?: 'condition' | 'capability-unsupported' | 'capability-unauthorized' | 'degraded';
  collapsed: boolean;
  /** Effective input semantics for a bound field node. */
  input?: EffectiveInputDefinition;
  protectedFromHiding: boolean;
  protectedReason?: ProtectedReason;
  missingCapabilities: string[];
  unauthorizedCapabilities: string[];
  boundValue?: JsonPrimitive | JsonPrimitive[];
  /** Localized static text, replaced by the bound value when `textBinding` has one. */
  resolvedText?: string;
  resolvedStatusTone?: 'idle' | 'running' | 'success' | 'warning' | 'danger';
  /** Localized labels, placeholder, helper text and accessibility text. */
  text: ResolvedNodeText;
  /** Options for select-type fields: runtime source or declared, labels localized. */
  options?: ResolvedOption[];
  /** Localized tab items for a `tabs` component. */
  tabItems?: ResolvedTabItem[];
  children: ResolvedNode[];
}

export interface ResolvedScreen {
  spec: ScreenNodeSpec;
  visible: boolean;
  /** Localized title and subtitle. */
  title: string;
  subtitle?: string;
  children: ResolvedNode[];
  /**
   * Required nodes that cannot work here (degraded, or required capability missing).
   * A screen with blocking nodes is shown degraded and its actions do not dispatch.
   */
  blockingNodeIds: string[];
}

export interface InputSubmissionInfo {
  status: 'submitted' | 'excluded';
  /** visible: at least one bound node is visible. hidden: all relevant bound nodes are hidden. */
  binding: 'visible' | 'hidden' | 'irrelevant' | 'degraded' | 'unbound';
  hiddenCategory?: 'user' | 'presentation';
  reason?: 'irrelevant' | 'degraded' | 'omitted' | 'no-default' | 'dropped-invalid';
  defaultApplied?: boolean;
  /** The hidden-value policy actually applied (after required-field correction). */
  appliedPolicy?: HiddenValuePolicy;
}

export interface ResolvedPresentationTree {
  uiId: string;
  mode: 'standalone' | 'hosted';
  renderShell: boolean;
  presentationMode: PresentationMode;
  activeScreenId: string;
  /** Tabs visible in this presentation mode, with localized labels. */
  visibleTabs: ResolvedTab[];
  /** Navigation groups with visible screens; empty when the definition declares none. */
  navigationGroups: ResolvedNavigationGroup[];
  /** Root requiredCapabilities check. When unavailable, every action is refused. */
  availability: ResolvedAvailability;
  /** Root optionalCapabilities and whether each is supported and authorized. Informational. */
  optionalCapabilities: Record<string, boolean>;
  /** Localized shell (title, subtitle, header actions) when the definition declares one. */
  shell?: ResolvedShell;
  /** Translator used for this tree; reuse it for messages and confirmation text. */
  translator: Translator;
  /** Active UI language of this tree. */
  language: string;
  screens: ResolvedScreen[];
  activeScreen?: ResolvedScreen;
  /**
   * The values a submission from this tree carries: the validated snapshot (ADR 0008).
   * Irrelevant values are excluded; hidden relevant values follow their policy and defaults.
   */
  effectiveSubmissionState: Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;
  /** Per state key: whether and why a value is submitted. */
  submission: Record<string, InputSubmissionInfo>;
  /** Effective input definitions keyed by state key. */
  inputDefinitions: Record<string, EffectiveInputDefinition>;
  /** Runtime option lists used for option validation. */
  optionSources?: Record<string, SelectOptionSpec[]>;
  /** Profile the tree was resolved for; dispatch rejects a tree from another profile. */
  profileId: string;
  /** Presentation inputs besides state, reused by dispatch to resolve its fresh snapshot. */
  resolvedWith: {
    userCustomization?: PostCogUserCustomization;
    sessionCollapsedState?: Record<string, boolean>;
    revealNodeIds?: string[];
  };
  diagnostics: PteDiagnostic[];
}

export interface ResolvePresentationOptions {
  ui: PostCogUiDefinition;
  hostContext: PostCogHostContextData;
  userCustomization?: PostCogUserCustomization;
  state: AppStateMap;
  activeScreenId?: string;
  sessionCollapsedState?: Record<string, boolean>;
  /**
   * Node ids to force visible and expanded (with their ancestors), overriding user hiding,
   * presentation mode, displayWhen and collapse. Used to recover from validation errors on
   * hidden relevant fields. Never overrides irrelevance or capability checks.
   */
  revealNodeIds?: string[];
  /** Host-supplied runtime option lists keyed by `optionsSource` id. */
  optionSources?: Record<string, SelectOptionSpec[]>;
  /** Language, fallback and host translation function (ADR 0010). */
  localization?: LocalizationOptions;
  /**
   * The previous tree for the same definition. Unchanged nodes and screens are reused by
   * identity (structural sharing), so renderers can skip work for them (PTE-AUD-009).
   */
  previousTree?: ResolvedPresentationTree;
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

function getProtectedReason(
  node: ComponentNodeSpec,
  defs: Map<string, EffectiveInputDefinition>
): ProtectedReason | undefined {
  if (node.customization?.protectedReason) {
    return node.customization.protectedReason;
  }
  const key = node.field?.stateKey;
  if (key && defs.get(key)?.required) {
    return 'required-control';
  }
  if (node.required) {
    return 'required-control';
  }
  return undefined;
}

function isProtectedFromHiding(node: ComponentNodeSpec, defs: Map<string, EffectiveInputDefinition>): boolean {
  if (getProtectedReason(node, defs) !== undefined) {
    return true;
  }
  // Controls/sections are protected unless explicitly marked hideable: true
  // `optional` is a deprecated alias of `hideable` (schema 1.1); `hideable` wins when both are set.
  return (node.customization?.hideable ?? node.customization?.optional) !== true;
}

interface MergedUserUiPrefs {
  presentationMode?: PresentationMode;
  defaultLandingScreenId?: string;
  hiddenSet: Set<string>;
  shownSet: Set<string>;
  collapsedSet: Set<string>;
  expandedSet: Set<string>;
  sectionOrder: Map<string, string[]>;
  preferredTabId?: string;
  collapsedGroupIds: Set<string>;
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
  const collapsedGroupIds = new Set<string>();

  if (!userCustomization) {
    return { hiddenSet, shownSet, collapsedSet, expandedSet, sectionOrder, collapsedGroupIds };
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
    return { hiddenSet, shownSet, collapsedSet, expandedSet, sectionOrder, collapsedGroupIds };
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
  let preferredTabId: string | undefined;

  for (const scope of scopes) {
    if (!scope) continue;
    if (scope.presentationMode) {
      presentationMode = scope.presentationMode;
    }
    if (scope.defaultLandingScreenId) {
      defaultLandingScreenId = scope.defaultLandingScreenId;
    }
    if (scope.navigationPreferences?.preferredTabId) {
      preferredTabId = scope.navigationPreferences.preferredTabId;
    }
    if (scope.navigationPreferences?.collapsedGroupIds) {
      collapsedGroupIds.clear();
      for (const id of scope.navigationPreferences.collapsedGroupIds) collapsedGroupIds.add(id);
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
    preferredTabId,
    collapsedGroupIds,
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

  const inputDefs = buildEffectiveInputDefinitions(ui, collectFieldBindings(ui), diagnostics);
  const translator = createTranslator(ui, {
    language: options.localization?.language ?? hostContext.language,
    fallbackLanguage: options.localization?.fallbackLanguage ?? hostContext.fallbackLanguage,
    translate: options.localization?.translate,
  });
  const tr = (key: string | undefined, fallback: string | undefined, path: string): string | undefined =>
    translator.t(key, fallback, undefined, path);
  const missingSources = new Set<string>();
  const resolveOptions = (
    nodeId: string,
    declared: SelectOptionSpec[] | undefined,
    source: string | undefined
  ): ResolvedOption[] | undefined => {
    let list = declared;
    if (source) {
      list = getOwn(options.optionSources, source);
      if (!list && !missingSources.has(source)) {
        missingSources.add(source);
        diagnostics.push(
          createDiagnostic(
            'OPTION_SOURCE_MISSING',
            'warning',
            `$.node(${nodeId}).field.optionsSource`,
            `Runtime option source "${source}" was not supplied; no options are offered.`
          )
        );
      }
      list = list ?? [];
    }
    if (!list) return undefined;
    return list.map((o) => ({
      value: o.value,
      label: tr(o.labelKey, o.label, `$.node(${nodeId}).options(${o.value}).label`) ?? o.label,
      ...(o.description !== undefined || o.descriptionKey !== undefined
        ? { description: tr(o.descriptionKey, o.description, `$.node(${nodeId}).options(${o.value}).description`) }
        : {}),
    }));
  };

  // Ancestor index: protected-descendant checks and the reveal path.
  const parentOf = new Map<string, string>();
  const protectedDescendant = new Map<string, boolean>();
  const indexNode = (node: ComponentNodeSpec, parentId: string | undefined): boolean => {
    if (parentId) parentOf.set(node.id, parentId);
    let anyProtected = false;
    for (const child of node.children ?? []) {
      const childProtected = indexNode(child, node.id);
      anyProtected = anyProtected || childProtected;
    }
    protectedDescendant.set(node.id, anyProtected);
    return anyProtected || getProtectedReason(node, inputDefs) !== undefined;
  };
  for (const screen of ui.screens) {
    for (const child of screen.children) indexNode(child, undefined);
  }

  const revealSet = new Set<string>();
  for (const id of options.revealNodeIds ?? []) {
    let current: string | undefined = id;
    let guard = 0;
    while (current !== undefined && !revealSet.has(current) && guard++ < 10000) {
      revealSet.add(current);
      current = parentOf.get(current);
    }
  }

  interface ParentContext {
    visible: boolean;
    hiddenCategory?: HiddenCategory;
    irrelevant: boolean;
    degraded: boolean;
    screenId: string;
    /** Ids from the screen root to the parent that are hidden (relevant) or collapsed. */
    revealPath: string[];
  }

  interface BindingOccurrence {
    key: string;
    node: ResolvedNode;
    screenId: string;
    revealPath: string[];
  }
  const occurrences: BindingOccurrence[] = [];
  const blockingByScreen = new Map<string, string[]>();

  const resolveNode = (node: ComponentNodeSpec, parent: ParentContext): ResolvedNode => {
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

    const protectedReason = getProtectedReason(node, inputDefs);
    const protectedFromHiding = isProtectedFromHiding(node, inputDefs);
    const revealed = revealSet.has(node.id);
    const applicable = !node.visibility || evaluateCondition(node.visibility, state, hostContext.capabilities);
    const capabilityBlocked = missingCapabilities.length > 0 || unauthorizedCapabilities.length > 0;
    const irrelevant = parent.irrelevant || capabilityBlocked || !applicable;
    const degradedInfo = getDegradedInfo(node);
    const degraded = parent.degraded || degradedInfo !== undefined;

    let visible = parent.visible;
    let hiddenByReason: ResolvedNode['hiddenByReason'];

    if (visible && !revealed && !isPresentationLevelVisible(node.presentationLevel, node.visibleInModes, presentationMode)) {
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

    if (visible && !applicable) {
      visible = false;
      hiddenByReason = 'condition';
    }

    if (visible && !revealed && node.displayWhen && !evaluateCondition(node.displayWhen, state, hostContext.capabilities)) {
      visible = false;
      hiddenByReason = 'display-condition';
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
      } else if (protectedDescendant.get(node.id)) {
        // PTE-AUD-018: hiding a container must not hide protected controls inside it.
        diagnostics.push(
          createDiagnostic(
            'CUSTOMIZATION_BLOCKED_PROTECTED_NODE',
            'warning',
            `$.userCustomization.hiddenNodeIds(${node.id})`,
            `"${node.id}" contains protected controls and cannot be hidden.`
          )
        );
      } else if (!revealed) {
        visible = false;
        hiddenByReason = 'user-hidden';
      }
    }

    let hiddenCategory: HiddenCategory | undefined;
    if (!visible) {
      if (irrelevant) hiddenCategory = 'irrelevant';
      else if (hiddenByReason === 'user-hidden') hiddenCategory = 'user';
      else if (hiddenByReason) hiddenCategory = 'presentation';
      else hiddenCategory = parent.hiddenCategory ?? 'presentation';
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

    if (degraded) {
      enabled = false;
      disabledByReason = 'degraded';
    }

    // Collapsed state for collapsible panels
    let collapsed = node.customization?.defaultCollapsed ?? false;
    if (userPrefs.collapsedSet.has(node.id)) collapsed = true;
    if (userPrefs.expandedSet.has(node.id)) collapsed = false;
    if (sessionCollapsedState && hasOwn(sessionCollapsedState, node.id)) {
      collapsed = sessionCollapsedState[node.id] === true;
    }
    if (revealed) collapsed = false;

    const input = node.field?.stateKey ? inputDefs.get(node.field.stateKey) : undefined;
    const isRequiredHere = node.required === true || input?.required === true;
    if (isRequiredHere && !parent.irrelevant && (degraded || capabilityBlocked)) {
      const list = blockingByScreen.get(parent.screenId) ?? [];
      list.push(node.id);
      blockingByScreen.set(parent.screenId, list);
    }

    const boundValue = node.field?.stateKey ? getOwn(state, node.field.stateKey) : undefined;

    const nodePath = `$.node(${node.id})`;
    let resolvedText = tr(node.props?.textKey, node.props?.text, `${nodePath}.props.text`);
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

    const selfNeedsReveal = (!visible && !irrelevant) || collapsed;
    const revealPath = selfNeedsReveal ? [...parent.revealPath, node.id] : parent.revealPath;
    const children = orderedChildren.map((child) =>
      resolveNode(child, {
        visible,
        hiddenCategory,
        irrelevant,
        degraded,
        screenId: parent.screenId,
        revealPath,
      })
    );

    const text: ResolvedNodeText = {};
    const label = tr(node.props?.labelKey, node.props?.label, `${nodePath}.props.label`);
    if (label !== undefined) text.label = label;
    const placeholder = tr(node.props?.placeholderKey, node.props?.placeholder, `${nodePath}.props.placeholder`);
    if (placeholder !== undefined) text.placeholder = placeholder;
    const helperText = tr(node.props?.helperTextKey, node.props?.helperText, `${nodePath}.props.helperText`);
    if (helperText !== undefined) text.helperText = helperText;
    const a11yLabel = tr(node.accessibility?.labelKey, node.accessibility?.label, `${nodePath}.accessibility.label`);
    if (a11yLabel !== undefined) text.accessibilityLabel = a11yLabel;
    const a11yHint = tr(node.accessibility?.hintKey, node.accessibility?.hint, `${nodePath}.accessibility.hint`);
    if (a11yHint !== undefined) text.accessibilityHint = a11yHint;

    const fieldOptions = node.field
      ? resolveOptions(node.id, input?.source === 'inputs' ? input.options : node.field.options, input?.optionsSource ?? node.field.optionsSource)
      : undefined;
    const tabItems = node.props?.tabItems?.map((item) => ({
      id: item.id,
      screenId: item.screenId,
      label: tr(item.labelKey, item.label, `${nodePath}.props.tabItems(${item.id})`) ?? item.label,
    }));

    const resolved: ResolvedNode = {
      spec: node,
      visible,
      hiddenByReason,
      hiddenCategory,
      relevant: !irrelevant,
      degraded,
      degradedReasons: degradedInfo?.reasons,
      revealed,
      enabled,
      ...(node.field?.readOnly === true ? { readOnly: true } : {}),
      disabledByReason,
      collapsed,
      input,
      protectedFromHiding,
      protectedReason,
      missingCapabilities,
      unauthorizedCapabilities,
      boundValue,
      resolvedText,
      resolvedStatusTone,
      text,
      ...(fieldOptions ? { options: fieldOptions } : {}),
      ...(tabItems ? { tabItems } : {}),
      children,
    };

    if (node.field?.stateKey) {
      occurrences.push({
        key: node.field.stateKey,
        node: resolved,
        screenId: parent.screenId,
        revealPath: !visible && !irrelevant ? [...parent.revealPath, node.id] : parent.revealPath,
      });
    }
    return resolved;
  };

  const resolvedScreens: ResolvedScreen[] = ui.screens.map((screen) => {
    const screenVisible = isPresentationLevelVisible(screen.presentationLevel, undefined, presentationMode);
    const orderedScreenChildren = reorderChildrenIfPermitted(
      screen.id,
      screen.children,
      userPrefs.sectionOrder.get(screen.id),
      allowReordering
    );
    const children = orderedScreenChildren.map((child) =>
      resolveNode(child, {
        visible: screenVisible,
        hiddenCategory: screenVisible ? undefined : 'presentation',
        irrelevant: false,
        degraded: false,
        screenId: screen.id,
        revealPath: [],
      })
    );
    return {
      spec: screen,
      visible: screenVisible,
      title: tr(screen.titleKey, screen.title, `$.screen(${screen.id}).title`) ?? screen.title,
      ...(screen.subtitle !== undefined || screen.subtitleKey !== undefined
        ? { subtitle: tr(screen.subtitleKey, screen.subtitle, `$.screen(${screen.id}).subtitle`) }
        : {}),
      children,
      blockingNodeIds: blockingByScreen.get(screen.id) ?? [],
    };
  });

  const { effectiveSubmissionState, submission } = computeSubmission(
    state,
    inputDefs,
    occurrences,
    options.optionSources,
    diagnostics
  );

  if (options.previousTree && options.previousTree.uiId === ui.id && options.previousTree.profileId === hostContext.profileId) {
    const prevScreens = new Map(options.previousTree.screens.map((sc) => [sc.spec.id, sc]));
    for (let i = 0; i < resolvedScreens.length; i += 1) {
      const prev = prevScreens.get(resolvedScreens[i].spec.id);
      if (prev) resolvedScreens[i] = shareScreen(prev, resolvedScreens[i]);
    }
  }

  const screenMap = new Map(resolvedScreens.map((s) => [s.spec.id, s]));
  const visibleTabSpecs = (ui.navigation?.tabs ?? []).filter((tab) =>
    isPresentationLevelVisible(tab.presentationLevel, undefined, presentationMode)
  );
  const preferredTabScreen = userPrefs.preferredTabId
    ? visibleTabSpecs.find((t) => t.id === userPrefs.preferredTabId)?.screenId
    : undefined;
  const isUsable = (id: string | undefined): id is string => !!id && screenMap.get(id)?.visible === true;
  // Explicit host request, then user landing preference, then preferred tab, then definition default.
  const requestedScreenId =
    options.activeScreenId ??
    [userPrefs.defaultLandingScreenId, preferredTabScreen].find(isUsable) ??
    ui.defaults?.defaultScreenId ??
    ui.screens[0]?.id;

  const activeScreen =
    (requestedScreenId ? screenMap.get(requestedScreenId) : undefined) ?? resolvedScreens[0];
  const activeScreenId = activeScreen?.spec.id ?? '';

  const visibleTabs: ResolvedTab[] = visibleTabSpecs.map((tab) => {
    const resolvedTab: ResolvedTab = { ...tab, label: tr(tab.labelKey, tab.label, `$.navigation.tabs(${tab.id})`) ?? tab.label };
    if (tab.badgeBinding) {
      const badge = getOwn(state, tab.badgeBinding);
      if (typeof badge === 'number' && Number.isFinite(badge)) resolvedTab.badge = badge;
      else if (typeof badge === 'string' && badge.trim().length > 0) resolvedTab.badge = badge.slice(0, 16);
    }
    return resolvedTab;
  });

  const navigationGroups: ResolvedNavigationGroup[] = (ui.navigation?.groups ?? [])
    .filter((g) => isPresentationLevelVisible(g.presentationLevel, undefined, presentationMode))
    .map((g) => ({
      id: g.id,
      label: tr(g.labelKey, g.label, `$.navigation.groups(${g.id})`) ?? g.label,
      screenIds: g.screenIds.filter((id) => screenMap.get(id)?.visible === true),
      collapsed: userPrefs.collapsedGroupIds.has(g.id),
    }))
    .filter((g) => g.screenIds.length > 0);

  const availability: ResolvedAvailability = { available: true, missingCapabilities: [], unauthorizedCapabilities: [] };
  for (const cap of ui.requiredCapabilities ?? []) {
    const grant = getOwn(hostContext.capabilities, cap);
    if (!grant || !grant.supported) availability.missingCapabilities.push(cap);
    else if (!grant.authorized) availability.unauthorizedCapabilities.push(cap);
  }
  availability.available =
    availability.missingCapabilities.length === 0 && availability.unauthorizedCapabilities.length === 0;
  if (!availability.available) {
    diagnostics.push(
      createDiagnostic(
        'UI_UNAVAILABLE',
        'warning',
        '$.requiredCapabilities',
        'The definition requires capabilities this host does not grant; it is shown as unavailable.'
      )
    );
  }
  const optionalCapabilities: Record<string, boolean> = {};
  for (const cap of ui.optionalCapabilities ?? []) {
    const grant = getOwn(hostContext.capabilities, cap);
    Object.defineProperty(optionalCapabilities, cap, {
      value: !!grant && grant.supported && grant.authorized,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  const shell: ResolvedShell | undefined = ui.shell
    ? {
        id: ui.shell.id,
        title: tr(ui.shell.titleKey, ui.shell.title, '$.shell.title') ?? ui.shell.title,
        ...(ui.shell.subtitle !== undefined || ui.shell.subtitleKey !== undefined
          ? { subtitle: tr(ui.shell.subtitleKey, ui.shell.subtitle, '$.shell.subtitle') }
          : {}),
        headerActions: (ui.shell.headerActions ?? []).map((h) => ({
          id: h.id,
          label: tr(h.labelKey, h.label, `$.shell.headerActions(${h.id})`) ?? h.label,
          spec: h,
        })),
      }
    : undefined;
  diagnostics.push(...translator.diagnostics);

  return {
    uiId: ui.id,
    mode: hostContext.mode,
    renderShell,
    presentationMode,
    activeScreenId,
    visibleTabs,
    navigationGroups,
    availability,
    optionalCapabilities,
    shell,
    translator,
    language: translator.language,
    screens: resolvedScreens,
    activeScreen,
    effectiveSubmissionState,
    submission,
    inputDefinitions: Object.fromEntries(inputDefs),
    optionSources: options.optionSources,
    profileId: hostContext.profileId,
    resolvedWith: {
      userCustomization: options.userCustomization,
      sessionCollapsedState,
      revealNodeIds: options.revealNodeIds,
    },
    diagnostics,
  };
}

function defineOwn<T>(target: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * Second pass: the submission value of every state key, computed per key from all of its
 * bindings at once, so the outcome does not depend on component order (PTE-AUD-019).
 */
function computeSubmission(
  state: AppStateMap,
  defs: Map<string, EffectiveInputDefinition>,
  occurrences: Array<{ key: string; node: ResolvedNode }>,
  optionSources: Record<string, SelectOptionSpec[]> | undefined,
  diagnostics: PteDiagnostic[]
): {
  effectiveSubmissionState: Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;
  submission: Record<string, InputSubmissionInfo>;
} {
  const values: Record<string, JsonPrimitive | JsonPrimitive[] | undefined> = {};
  const submission: Record<string, InputSubmissionInfo> = {};
  const byKey = new Map<string, ResolvedNode[]>();
  for (const occ of occurrences) {
    const list = byKey.get(occ.key) ?? [];
    list.push(occ.node);
    byKey.set(occ.key, list);
  }

  // Unbound, undeclared host state passes through unchanged.
  for (const key of Object.keys(state)) {
    if (byKey.has(key) || defs.has(key)) continue;
    const value = state[key];
    if (value === undefined) continue;
    defineOwn(values, key, value);
    defineOwn(submission, key, { status: 'submitted', binding: 'unbound' });
  }

  for (const [key, def] of defs) {
    const nodes = byKey.get(key) ?? [];
    const current = getOwn(state, key) as InputValue;

    if (nodes.length === 0) {
      // Declared in `inputs` with no control: submitted as is, default when absent.
      const value = current !== undefined ? current : def.default;
      if (value !== undefined) defineOwn(values, key, value);
      defineOwn(submission, key, {
        status: 'submitted',
        binding: 'unbound',
        defaultApplied: current === undefined && def.default !== undefined,
      });
      continue;
    }

    const usable = nodes.filter((n) => n.relevant && !n.degraded);
    if (usable.length === 0) {
      const anyDegraded = nodes.some((n) => n.relevant && n.degraded);
      defineOwn(submission, key, {
        status: 'excluded',
        binding: anyDegraded ? 'degraded' : 'irrelevant',
        reason: anyDegraded ? 'degraded' : 'irrelevant',
      });
      continue;
    }

    if (usable.some((n) => n.visible)) {
      if (current !== undefined) defineOwn(values, key, current);
      defineOwn(submission, key, { status: 'submitted', binding: 'visible' });
      continue;
    }

    const hiddenCategory: 'user' | 'presentation' = usable.some((n) => n.hiddenCategory === 'user')
      ? 'user'
      : 'presentation';
    let policy = def.hiddenValuePolicy;
    if (def.required && (policy === 'omit-when-hidden' || policy === 'preserve-skip-optional')) {
      diagnostics.push(
        createDiagnostic(
          'HIDDEN_POLICY_CONFLICT',
          'warning',
          `$.state(${key})`,
          `"${key}" is required, so "${policy}" cannot drop it while hidden; it is preserved and validated.`
        )
      );
      policy = 'preserve-and-validate';
    }

    if (policy === 'omit-when-hidden') {
      defineOwn(submission, key, { status: 'excluded', binding: 'hidden', hiddenCategory, reason: 'omitted', appliedPolicy: policy });
      continue;
    }

    if (policy === 'use-default-when-hidden') {
      if (def.default === undefined && !def.required) {
        defineOwn(submission, key, { status: 'excluded', binding: 'hidden', hiddenCategory, reason: 'no-default', appliedPolicy: policy });
        continue;
      }
      if (def.default !== undefined) defineOwn(values, key, def.default);
      defineOwn(submission, key, {
        status: 'submitted',
        binding: 'hidden',
        hiddenCategory,
        defaultApplied: def.default !== undefined,
        appliedPolicy: policy,
      });
      continue;
    }

    const value = current !== undefined ? current : def.default;
    if (policy === 'preserve-skip-optional' && checkInputValue(def, value, key, { optionSources }).length > 0) {
      diagnostics.push(
        createDiagnostic(
          'HIDDEN_VALUE_DROPPED',
          'warning',
          `$.state(${key})`,
          `The hidden optional value of "${key}" is invalid and was not submitted.`
        )
      );
      defineOwn(submission, key, { status: 'excluded', binding: 'hidden', hiddenCategory, reason: 'dropped-invalid', appliedPolicy: policy });
      continue;
    }
    if (value !== undefined) defineOwn(values, key, value);
    defineOwn(submission, key, {
      status: 'submitted',
      binding: 'hidden',
      hiddenCategory,
      defaultApplied: current === undefined && def.default !== undefined,
      appliedPolicy: policy,
    });
  }

  return { effectiveSubmissionState: values, submission };
}


/* ------------------------------------------------------------------------ */
/* Structural sharing                                                        */
/* ------------------------------------------------------------------------ */

function nodeFingerprint(node: ResolvedNode): string {
  // Everything except `spec` (compared by identity) and `children` (compared recursively).
  const { spec: _spec, children: _children, ...rest } = node;
  void _spec;
  void _children;
  return JSON.stringify(rest);
}

/** Spec equality without children (compared separately). Hosts may rebuild equal definitions. */
function specShallowEqual(a: object, b: object): boolean {
  if (a === b) return true;
  const strip = (o: object) => JSON.stringify({ ...o, children: undefined });
  return strip(a) === strip(b);
}

function shareChildren(prev: ResolvedNode[], next: ResolvedNode[]): { list: ResolvedNode[]; same: boolean } {
  const prevById = new Map(prev.map((n) => [n.spec.id, n]));
  let same = prev.length === next.length;
  const list = next.map((n, idx) => {
    const p = prevById.get(n.spec.id);
    const shared = p ? shareNode(p, n) : n;
    if (shared !== prev[idx]) same = false;
    return shared;
  });
  return { list, same };
}

function shareNode(prev: ResolvedNode, next: ResolvedNode): ResolvedNode {
  if (!specShallowEqual(prev.spec, next.spec)) return next;
  const children = shareChildren(prev.children, next.children);
  if (children.same && nodeFingerprint(prev) === nodeFingerprint(next)) return prev;
  return children.same ? { ...next, children: prev.children } : { ...next, children: children.list };
}

function shareScreen(prev: ResolvedScreen, next: ResolvedScreen): ResolvedScreen {
  if (!specShallowEqual(prev.spec, next.spec)) return next;
  const children = shareChildren(prev.children, next.children);
  const { spec: _a, children: _b, ...prevRest } = prev;
  const { spec: _c, children: _d, ...nextRest } = next;
  void _a; void _b; void _c; void _d;
  if (children.same && JSON.stringify(prevRest) === JSON.stringify(nextRest)) return prev;
  return { ...next, children: children.same ? prev.children : children.list };
}
