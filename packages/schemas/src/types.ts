export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type PresentationMode = 'basic' | 'standard' | 'advanced';
export type PresentationLevel = 'always' | PresentationMode;
export type ThemeAppearanceMode = 'light' | 'dark';
export type ThemeDensity = 'compact' | 'comfortable' | 'spacious';

export const BUILT_IN_COMPONENT_TYPES = [
  'screen',
  'vstack',
  'hstack',
  'section',
  'card',
  'collapsible-panel',
  'tabs',
  'heading',
  'text',
  'divider',
  'status-indicator',
  'button',
  'text-input',
  'multiline-input',
  'numeric-input',
  'toggle',
  'select',
  'slider',
] as const;

export type BuiltInComponentType = (typeof BUILT_IN_COMPONENT_TYPES)[number];

export type SemanticTone = 'default' | 'secondary' | 'muted' | 'accent' | 'success' | 'warning' | 'danger';
export type SurfaceTokenName = 'canvas' | 'surface' | 'surfaceElevated' | 'surfaceMuted' | 'accentMuted' | 'successSurface' | 'warningSurface' | 'dangerSurface';
export type SpacingSizeName = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';
export type SemanticAccessibilityRole =
  | 'none'
  | 'text'
  | 'header'
  | 'button'
  | 'switch'
  | 'adjustable'
  | 'combobox'
  | 'tab'
  | 'tablist'
  | 'summary'
  | 'alert';

export type ProtectedReason = 'required-control' | 'critical-status' | 'accessibility' | 'security-notice';

export type HiddenValuePolicy =
  | 'preserve-and-validate'
  | 'preserve-skip-optional'
  | 'use-default-when-hidden'
  | 'omit-when-hidden';

export type VisibilityConditionSpec =
  | { kind: 'equals'; stateKey: string; value: JsonPrimitive }
  | { kind: 'notEquals'; stateKey: string; value: JsonPrimitive }
  | { kind: 'in'; stateKey: string; values: JsonPrimitive[] }
  | { kind: 'truthy'; stateKey: string }
  | { kind: 'falsy'; stateKey: string }
  | { kind: 'capability'; capability: string; requireAuthorized?: boolean }
  | { kind: 'and'; conditions: VisibilityConditionSpec[] }
  | { kind: 'or'; conditions: VisibilityConditionSpec[] }
  | { kind: 'not'; condition: VisibilityConditionSpec };

export interface SelectOptionSpec {
  value: string;
  label: string;
  /** 1.1: localization key; `label` is the fallback text. */
  labelKey?: string;
  description?: string;
  descriptionKey?: string;
}

/** 1.1: a resource the host resolves by id. URIs are never accepted. */
export interface ResourceRefSpec {
  kind: 'icon' | 'image' | 'asset';
  id: string;
}

export type InputValueType = 'string' | 'number' | 'integer' | 'boolean' | 'option' | 'option-list' | 'string-list';

/**
 * 1.1: shared input definition, keyed by state key in `PostCogUiDefinition.inputs`.
 * When present it is the authoritative source of validation and submission semantics for
 * every node bound to that state key, whatever their order.
 */
export interface InputDefinitionSpec {
  type: InputValueType;
  required?: boolean;
  default?: JsonPrimitive | JsonPrimitive[];
  hiddenValuePolicy?: HiddenValuePolicy;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  sensitive?: boolean;
  options?: SelectOptionSpec[];
  optionsSource?: string;
  label?: string;
  labelKey?: string;
}

export interface FieldBindingSpec {
  stateKey: string;
  required?: boolean;
  hiddenValuePolicy?: HiddenValuePolicy;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  options?: SelectOptionSpec[];
  /** 1.1: id of a host-supplied runtime option list (see ResolvePresentationOptions.optionSources). */
  optionsSource?: string;
  sensitive?: boolean;
  /**
   * 1.1 (Stage 3A): the value is shown and announced but cannot be changed by the user. Unlike a
   * disabled control, a read-only control is not greyed out. Hosts can still set the value.
   */
  readOnly?: boolean;
}

export interface ActionConfirmationSpec {
  title: string;
  titleKey?: string;
  message: string;
  messageKey?: string;
  confirmLabel?: string;
  confirmLabelKey?: string;
  cancelLabel?: string;
  cancelLabelKey?: string;
}

export interface ActionBindingSpec {
  actionId: string;
  requiredCapabilities?: string[];
  validateScreenBeforeDispatch?: boolean;
  confirmationRequired?: ActionConfirmationSpec;
  staticParams?: Record<string, JsonPrimitive>;
}

export interface CustomizationHintsSpec {
  optional?: boolean;
  hideable?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  reorderable?: boolean;
  protectedReason?: ProtectedReason;
}

export interface StyleRefsSpec {
  tone?: SemanticTone;
  surface?: SurfaceTokenName;
  padding?: SpacingSizeName;
  gap?: SpacingSizeName;
  align?: 'start' | 'center' | 'end' | 'stretch';
  justify?: 'start' | 'center' | 'end' | 'space-between';
  wrap?: boolean;
  flex?: number;
}

export interface ResponsiveHintsSpec {
  maxContentWidth?: number;
  compactStackDirection?: 'vertical' | 'horizontal';
  columns?: {
    compact?: number;
    regular?: number;
    expanded?: number;
  };
}

export interface AccessibilityMetadataSpec {
  label?: string;
  labelKey?: string;
  hint?: string;
  hintKey?: string;
  role?: SemanticAccessibilityRole;
  liveRegion?: 'none' | 'polite' | 'assertive';
  headingLevel?: 1 | 2 | 3 | 4;
}

export interface ComponentPropsSpec {
  label?: string;
  labelKey?: string;
  text?: string;
  textKey?: string;
  textBinding?: string;
  placeholder?: string;
  placeholderKey?: string;
  helperText?: string;
  helperTextKey?: string;
  icon?: ResourceRefSpec;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  statusTone?: 'idle' | 'running' | 'success' | 'warning' | 'danger';
  statusToneBinding?: string;
  unit?: string;
  rows?: number;
  tabItems?: Array<{ id: string; label: string; labelKey?: string; screenId: string }>;
}

export interface ComponentNodeSpec {
  id: string;
  type: BuiltInComponentType | string;
  presentationLevel?: PresentationLevel;
  visibleInModes?: PresentationMode[];
  /** 1.1: the screen cannot operate without this node; if it cannot render, the screen degrades. */
  required?: boolean;
  /**
   * Declared applicability. When false the node and its subtree are irrelevant to the current
   * operation: hidden, excluded from submission and never required.
   */
  visibility?: VisibilityConditionSpec;
  /** 1.1: presentation-only condition. Values of nodes hidden by it stay relevant. */
  displayWhen?: VisibilityConditionSpec;
  enabledWhen?: VisibilityConditionSpec;
  requiredCapabilities?: string[];
  customization?: CustomizationHintsSpec;
  field?: FieldBindingSpec;
  action?: ActionBindingSpec;
  styleRefs?: StyleRefsSpec;
  responsive?: ResponsiveHintsSpec;
  accessibility?: AccessibilityMetadataSpec;
  props?: ComponentPropsSpec;
  /** 1.1: typed properties for namespaced custom components only. */
  customProps?: Record<string, JsonValue>;
  children?: ComponentNodeSpec[];
  extensions?: Record<string, JsonValue>;
}

export interface ScreenNodeSpec {
  id: string;
  route: string;
  title: string;
  titleKey?: string;
  subtitle?: string;
  subtitleKey?: string;
  presentationLevel?: PresentationLevel;
  accessibility?: AccessibilityMetadataSpec;
  responsive?: ResponsiveHintsSpec;
  children: ComponentNodeSpec[];
  extensions?: Record<string, JsonValue>;
}

export interface NavigationGroupSpec {
  id: string;
  label: string;
  labelKey?: string;
  presentationLevel?: PresentationLevel;
  screenIds: string[];
}

export interface TabItemSpec {
  id: string;
  label: string;
  labelKey?: string;
  screenId: string;
  badgeBinding?: string;
  presentationLevel?: PresentationLevel;
}

export interface ShellHeaderActionSpec {
  id: string;
  label: string;
  labelKey?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  action: ActionBindingSpec;
}

export interface ShellSpec {
  id: string;
  title: string;
  titleKey?: string;
  subtitle?: string;
  subtitleKey?: string;
  navigationStyle?: 'tabs' | 'segmented' | 'none';
  headerActions?: ShellHeaderActionSpec[];
}

export interface UiCustomizationPolicySpec {
  allowThemeOverride?: boolean;
  allowDensityOverride?: boolean;
  allowModeSwitch?: boolean;
  allowSectionReordering?: boolean;
}

export interface UiDefaultsSpec {
  defaultScreenId: string;
  presentationMode?: PresentationMode;
  themeId?: string;
  stateDefaults?: Record<string, JsonPrimitive | JsonPrimitive[]>;
}

export interface PostCogUiDefinition {
  $schema?: string;
  schemaVersion: string;
  id: string;
  kind: 'application' | 'module' | 'hybrid';
  appId?: string;
  moduleId?: string;
  title: string;
  titleKey?: string;
  description?: string;
  descriptionKey?: string;
  version: string;
  /** 1.1: extension namespaces the definition cannot work without. */
  requiredExtensions?: string[];
  /** 1.1: engine features the definition cannot work without (see PTE_SUPPORTED_FEATURES). */
  requiredFeatures?: string[];
  /** 1.1: shared input definitions keyed by state key. */
  inputs?: Record<string, InputDefinitionSpec>;
  /** 1.1: bundled translations: language tag -> key -> text. Host translations take precedence. */
  strings?: Record<string, Record<string, string>>;
  requiredCapabilities?: string[];
  optionalCapabilities?: string[];
  defaults?: UiDefaultsSpec;
  customizationPolicy?: UiCustomizationPolicySpec;
  shell?: ShellSpec;
  navigation?: {
    groups?: NavigationGroupSpec[];
    tabs?: TabItemSpec[];
  };
  screens: ScreenNodeSpec[];
  extensions?: Record<string, JsonValue>;
}

/* -------------------------------------------------------------------------- */
/* Theme Contracts                                                            */
/* -------------------------------------------------------------------------- */

export interface ThemeColorTokens {
  canvas: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnAccent: string;
  accent: string;
  accentMuted: string;
  accentPressed: string;
  border: string;
  borderStrong: string;
  divider: string;
  focus: string;
  success: string;
  successSurface: string;
  warning: string;
  warningSurface: string;
  danger: string;
  dangerSurface: string;
  disabledSurface: string;
  disabledText: string;
  disabledBorder: string;
}

/** Numeric font weight accepted by React Native `fontWeight` (PTE 1.1 theme token). */
export type ThemeFontWeight = '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900';

export interface ThemeTypographyTokens {
  fontFamilySans: string;
  fontFamilyMono: string;
  scaleMultiplier: number;
  sizes: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    xxl: number;
  };
  lineHeights: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    xxl: number;
  };
  /** 1.1: customizable through `typography.weights` in a theme appearance. */
  weights: {
    regular: ThemeFontWeight;
    medium: ThemeFontWeight;
    semibold: ThemeFontWeight;
    bold: ThemeFontWeight;
  };
}

export interface ThemeSpacingTokens {
  none: number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
}

export interface ThemeBorderTokens {
  widths: {
    none: number;
    thin: number;
    medium: number;
    thick: number;
  };
  radii: {
    none: number;
    sm: number;
    md: number;
    lg: number;
    pill: number;
  };
}

export interface ThemeElevationSpec {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffsetY: number;
  elevation: number;
}

export interface ThemeElevationTokens {
  none: ThemeElevationSpec;
  low: ThemeElevationSpec;
  medium: ThemeElevationSpec;
  high: ThemeElevationSpec;
}

export interface ThemeStateTokens {
  pressedOpacity: number;
  disabledOpacity: number;
  focusRingWidth: number;
  focusRingOffset: number;
}

export interface ThemeMotionTokens {
  reducedMotion: boolean;
  durationFastMs: number;
  durationNormalMs: number;
}

export interface ComponentStyleOverride {
  radiusKey?: keyof ThemeBorderTokens['radii'];
  borderWidthKey?: keyof ThemeBorderTokens['widths'];
  paddingKey?: keyof ThemeSpacingTokens;
  elevationKey?: keyof ThemeElevationTokens;
}

export interface ThemeComponentOverrides {
  button?: ComponentStyleOverride;
  card?: ComponentStyleOverride;
  input?: ComponentStyleOverride;
  section?: ComponentStyleOverride;
  panel?: ComponentStyleOverride;
  tabs?: ComponentStyleOverride;
}

export interface PartialThemeAppearance {
  colors?: Partial<ThemeColorTokens>;
  /** 1.1: namespaced host or application semantic colors, e.g. "chat:userBubble". */
  extensionColors?: Record<string, string>;
  typography?: {
    fontFamilySans?: string;
    fontFamilyMono?: string;
    scaleMultiplier?: number;
    sizes?: Partial<ThemeTypographyTokens['sizes']>;
    lineHeights?: Partial<ThemeTypographyTokens['lineHeights']>;
    /** 1.1 */
    weights?: Partial<ThemeTypographyTokens['weights']>;
  };
  spacing?: Partial<ThemeSpacingTokens>;
  density?: ThemeDensity;
  borders?: {
    widths?: Partial<ThemeBorderTokens['widths']>;
    radii?: Partial<ThemeBorderTokens['radii']>;
  };
  elevation?: Partial<ThemeElevationTokens>;
  states?: Partial<ThemeStateTokens>;
  motion?: Partial<ThemeMotionTokens>;
  components?: ThemeComponentOverrides;
}

export interface PostCogThemeDefinition {
  $schema?: string;
  schemaVersion: string;
  id: string;
  name: string;
  version: string;
  extends?: string;
  defaultAppearance?: ThemeAppearanceMode;
  appearances: {
    light?: PartialThemeAppearance;
    dark?: PartialThemeAppearance;
  };
  extensions?: Record<string, JsonValue>;
}

export interface ResolvedTheme {
  themeId: string;
  themeName: string;
  appearance: ThemeAppearanceMode;
  density: ThemeDensity;
  colors: ThemeColorTokens;
  /** 1.1: resolved namespaced semantic colors (concrete values). */
  extensionColors: Record<string, string>;
  typography: ThemeTypographyTokens;
  spacing: ThemeSpacingTokens;
  borders: ThemeBorderTokens;
  elevation: ThemeElevationTokens;
  states: ThemeStateTokens;
  motion: ThemeMotionTokens;
  components: Required<ThemeComponentOverrides>;
}

/* -------------------------------------------------------------------------- */
/* User Customization Contracts                                               */
/* -------------------------------------------------------------------------- */

export interface UserColorOverrides {
  accent?: string;
  accentMuted?: string;
  accentPressed?: string;
  focus?: string;
  surface?: string;
  canvas?: string;
}

export interface UserTypographyPreferences {
  scaleMultiplier?: number;
}

export interface UserComponentStylingPreferences {
  cornerStyle?: 'sharp' | 'rounded' | 'pill';
}

/**
 * 1.1 theme selection mode:
 * - inherit: use the host/application theme; user token overrides are not applied.
 * - override: inherit and override selected tokens (colorOverrides, cornerStyle).
 * - explicit: a complete catalog theme (activeThemeId) replaces the inherited theme, where policy permits.
 * When absent: explicit if activeThemeId is set, otherwise override.
 */
export type ThemeSelectionMode = 'inherit' | 'override' | 'explicit';

export interface CustomizationScopePreferences {
  themeMode?: ThemeSelectionMode;
  activeThemeId?: string;
  appearance?: ThemeAppearanceMode;
  density?: ThemeDensity;
  presentationMode?: PresentationMode;
  defaultLandingScreenId?: string;
  reducedMotion?: boolean;
  colorOverrides?: UserColorOverrides;
  typography?: UserTypographyPreferences;
  componentStyling?: UserComponentStylingPreferences;
  hiddenNodeIds?: string[];
  shownNodeIds?: string[];
  collapsedPanelIds?: string[];
  expandedPanelIds?: string[];
  sectionOrder?: Record<string, string[]>;
  navigationPreferences?: {
    preferredTabId?: string;
    collapsedGroupIds?: string[];
  };
}

export interface PostCogUserCustomization {
  $schema?: string;
  schemaVersion: string;
  profileId: string;
  updatedAt?: string;
  global?: CustomizationScopePreferences;
  applications?: Record<string, CustomizationScopePreferences>;
  modules?: Record<string, CustomizationScopePreferences>;
  extensions?: Record<string, JsonValue>;
}

/* -------------------------------------------------------------------------- */
/* Host Integration Contracts                                                 */
/* -------------------------------------------------------------------------- */

export interface CapabilityGrant {
  supported: boolean;
  authorized: boolean;
  reason?: string;
}

export interface ModuleThemeOverridePolicy {
  allowModuleThemeOverrides?: boolean;
  allowAccentOverride?: boolean;
  allowSurfaceOverride?: boolean;
  allowTypographyOverride?: boolean;
  allowSpacingOverride?: boolean;
  allowBorderOverride?: boolean;
  allowComponentStyleOverride?: boolean;
  allowExtensionColorOverride?: boolean;
  allowedColorTokens?: Array<keyof ThemeColorTokens>;
  allowedExtensionColors?: string[];
}

export interface HostIntegrationPolicy {
  renderModuleShell?: boolean;
  allowUserThemeCustomization?: boolean;
  allowUserColorOverrides?: boolean;
  allowUserDensityOverride?: boolean;
  allowUserModeSwitch?: boolean;
  allowUserFieldHiding?: boolean;
  allowUserSectionReordering?: boolean;
  /** 1.1: allow a user-selected complete theme (themeMode explicit). Default: standalone true, hosted false. */
  allowUserFullThemeSelection?: boolean;
  allowedActionPrefixes?: string[];
  moduleThemePolicy?: ModuleThemeOverridePolicy;
}

export interface PostCogHostContextData {
  $schema?: string;
  schemaVersion?: string;
  mode: 'standalone' | 'hosted';
  profileId: string;
  hostId?: string;
  appearance: ThemeAppearanceMode;
  /** 1.1: active UI language (BCP 47). */
  language?: string;
  /** 1.1: language used when a key has no translation in `language`. */
  fallbackLanguage?: string;
  capabilities: Record<string, CapabilityGrant>;
  policy: HostIntegrationPolicy;
}
