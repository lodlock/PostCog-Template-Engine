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
  description?: string;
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
  sensitive?: boolean;
}

export interface ActionConfirmationSpec {
  title: string;
  message: string;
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
  hint?: string;
  role?: SemanticAccessibilityRole;
  liveRegion?: 'none' | 'polite' | 'assertive';
  headingLevel?: 1 | 2 | 3 | 4;
}

export interface ComponentPropsSpec {
  label?: string;
  text?: string;
  textBinding?: string;
  placeholder?: string;
  helperText?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  statusTone?: 'idle' | 'running' | 'success' | 'warning' | 'danger';
  statusToneBinding?: string;
  unit?: string;
  rows?: number;
  tabItems?: Array<{ id: string; label: string; screenId: string }>;
}

export interface ComponentNodeSpec {
  id: string;
  type: BuiltInComponentType | string;
  presentationLevel?: PresentationLevel;
  visibleInModes?: PresentationMode[];
  visibility?: VisibilityConditionSpec;
  enabledWhen?: VisibilityConditionSpec;
  requiredCapabilities?: string[];
  customization?: CustomizationHintsSpec;
  field?: FieldBindingSpec;
  action?: ActionBindingSpec;
  styleRefs?: StyleRefsSpec;
  responsive?: ResponsiveHintsSpec;
  accessibility?: AccessibilityMetadataSpec;
  props?: ComponentPropsSpec;
  children?: ComponentNodeSpec[];
  extensions?: Record<string, JsonValue>;
}

export interface ScreenNodeSpec {
  id: string;
  route: string;
  title: string;
  subtitle?: string;
  presentationLevel?: PresentationLevel;
  accessibility?: AccessibilityMetadataSpec;
  responsive?: ResponsiveHintsSpec;
  children: ComponentNodeSpec[];
  extensions?: Record<string, JsonValue>;
}

export interface NavigationGroupSpec {
  id: string;
  label: string;
  presentationLevel?: PresentationLevel;
  screenIds: string[];
}

export interface TabItemSpec {
  id: string;
  label: string;
  screenId: string;
  badgeBinding?: string;
  presentationLevel?: PresentationLevel;
}

export interface ShellHeaderActionSpec {
  id: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  action: ActionBindingSpec;
}

export interface ShellSpec {
  id: string;
  title: string;
  subtitle?: string;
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
  description?: string;
  version: string;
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
  weights: {
    regular: '400';
    medium: '500';
    semibold: '600';
    bold: '700';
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
  typography?: {
    fontFamilySans?: string;
    fontFamilyMono?: string;
    scaleMultiplier?: number;
    sizes?: Partial<ThemeTypographyTokens['sizes']>;
    lineHeights?: Partial<ThemeTypographyTokens['lineHeights']>;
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

export interface CustomizationScopePreferences {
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
  allowedColorTokens?: Array<keyof ThemeColorTokens>;
}

export interface HostIntegrationPolicy {
  renderModuleShell?: boolean;
  allowUserThemeCustomization?: boolean;
  allowUserColorOverrides?: boolean;
  allowUserDensityOverride?: boolean;
  allowUserModeSwitch?: boolean;
  allowUserFieldHiding?: boolean;
  allowUserSectionReordering?: boolean;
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
  capabilities: Record<string, CapabilityGrant>;
  policy: HostIntegrationPolicy;
}
