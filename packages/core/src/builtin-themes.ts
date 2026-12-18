import {
  PostCogThemeDefinition,
  PTE_SCHEMA_VERSION,
  ResolvedTheme,
  ThemeAppearanceMode,
  ThemeBorderTokens,
  ThemeColorTokens,
  ThemeComponentOverrides,
  ThemeElevationTokens,
  ThemeMotionTokens,
  ThemeSpacingTokens,
  ThemeStateTokens,
  ThemeTypographyTokens,
} from '@postcog/schemas';

export const BUILTIN_DEFAULT_LIGHT_COLORS: ThemeColorTokens = {
  canvas: '#F6F7FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EDF0F7',
  textPrimary: '#111827',
  textSecondary: '#374151',
  textMuted: '#6B7280',
  textOnAccent: '#FFFFFF',
  accent: '#4F46E5',
  accentMuted: '#E0E7FF',
  accentPressed: '#4338CA',
  border: '#D1D5DB',
  borderStrong: '#9CA3AF',
  divider: '#E5E7EB',
  focus: '#2563EB',
  success: '#047857',
  successSurface: '#D1FAE5',
  warning: '#B45309',
  warningSurface: '#FEF3C7',
  danger: '#B91C1C',
  dangerSurface: '#FEE2E2',
  disabledSurface: '#F3F4F6',
  disabledText: '#9CA3AF',
  disabledBorder: '#E5E7EB',
};

export const BUILTIN_DEFAULT_DARK_COLORS: ThemeColorTokens = {
  canvas: '#0B1020',
  surface: '#141B2D',
  surfaceElevated: '#1C253D',
  surfaceMuted: '#192238',
  textPrimary: '#F3F4F6',
  textSecondary: '#D1D5DB',
  textMuted: '#9CA3AF',
  textOnAccent: '#FFFFFF',
  accent: '#6366F1',
  accentMuted: '#1E1B4B',
  accentPressed: '#4F46E5',
  border: '#2D3748',
  borderStrong: '#4A5568',
  divider: '#252F42',
  focus: '#60A5FA',
  success: '#34D399',
  successSurface: '#064E3B',
  warning: '#FBBF24',
  warningSurface: '#451A03',
  danger: '#F87171',
  dangerSurface: '#450A0A',
  disabledSurface: '#1A202C',
  disabledText: '#6B7280',
  disabledBorder: '#2D3748',
};

export const BUILTIN_TYPOGRAPHY: ThemeTypographyTokens = {
  fontFamilySans: 'System',
  fontFamilyMono: 'monospace',
  scaleMultiplier: 1.0,
  sizes: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
  },
  lineHeights: {
    xs: 16,
    sm: 20,
    md: 24,
    lg: 26,
    xl: 30,
    xxl: 36,
  },
  weights: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
};

export const BUILTIN_SPACING: ThemeSpacingTokens = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const BUILTIN_BORDERS: ThemeBorderTokens = {
  widths: {
    none: 0,
    thin: 1,
    medium: 2,
    thick: 3,
  },
  radii: {
    none: 0,
    sm: 4,
    md: 8,
    lg: 12,
    pill: 999,
  },
};

export const BUILTIN_LIGHT_ELEVATION: ThemeElevationTokens = {
  none: { shadowColor: '#000000', shadowOpacity: 0, shadowRadius: 0, shadowOffsetY: 0, elevation: 0 },
  low: { shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 4, shadowOffsetY: 2, elevation: 2 },
  medium: { shadowColor: '#0F172A', shadowOpacity: 0.1, shadowRadius: 8, shadowOffsetY: 4, elevation: 4 },
  high: { shadowColor: '#0F172A', shadowOpacity: 0.16, shadowRadius: 16, shadowOffsetY: 8, elevation: 8 },
};

export const BUILTIN_DARK_ELEVATION: ThemeElevationTokens = {
  none: { shadowColor: '#000000', shadowOpacity: 0, shadowRadius: 0, shadowOffsetY: 0, elevation: 0 },
  low: { shadowColor: '#000000', shadowOpacity: 0.25, shadowRadius: 4, shadowOffsetY: 2, elevation: 2 },
  medium: { shadowColor: '#000000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffsetY: 4, elevation: 4 },
  high: { shadowColor: '#000000', shadowOpacity: 0.45, shadowRadius: 16, shadowOffsetY: 8, elevation: 8 },
};

export const BUILTIN_STATES: ThemeStateTokens = {
  pressedOpacity: 0.85,
  disabledOpacity: 0.55,
  focusRingWidth: 2,
  focusRingOffset: 2,
};

export const BUILTIN_MOTION: ThemeMotionTokens = {
  reducedMotion: false,
  durationFastMs: 120,
  durationNormalMs: 220,
};

export const BUILTIN_COMPONENTS: Required<ThemeComponentOverrides> = {
  button: { radiusKey: 'md', borderWidthKey: 'thin', paddingKey: 'md', elevationKey: 'none' },
  card: { radiusKey: 'lg', borderWidthKey: 'thin', paddingKey: 'lg', elevationKey: 'low' },
  input: { radiusKey: 'md', borderWidthKey: 'thin', paddingKey: 'md', elevationKey: 'none' },
  section: { radiusKey: 'lg', borderWidthKey: 'thin', paddingKey: 'md', elevationKey: 'none' },
  panel: { radiusKey: 'md', borderWidthKey: 'thin', paddingKey: 'md', elevationKey: 'none' },
  tabs: { radiusKey: 'md', borderWidthKey: 'thin', paddingKey: 'xs', elevationKey: 'none' },
};

export function createBuiltinResolvedTheme(appearance: ThemeAppearanceMode): ResolvedTheme {
  return {
    themeId: 'postcog.default',
    themeName: 'PostCog Default',
    appearance,
    density: 'comfortable',
    colors: {
      ...(appearance === 'dark' ? BUILTIN_DEFAULT_DARK_COLORS : BUILTIN_DEFAULT_LIGHT_COLORS),
    },
    extensionColors: {},
    typography: {
      ...BUILTIN_TYPOGRAPHY,
      sizes: { ...BUILTIN_TYPOGRAPHY.sizes },
      lineHeights: { ...BUILTIN_TYPOGRAPHY.lineHeights },
      weights: { ...BUILTIN_TYPOGRAPHY.weights },
    },
    spacing: { ...BUILTIN_SPACING },
    borders: {
      widths: { ...BUILTIN_BORDERS.widths },
      radii: { ...BUILTIN_BORDERS.radii },
    },
    elevation: structuredCloneSafe(appearance === 'dark' ? BUILTIN_DARK_ELEVATION : BUILTIN_LIGHT_ELEVATION),
    states: { ...BUILTIN_STATES },
    motion: { ...BUILTIN_MOTION },
    components: structuredCloneSafe(BUILTIN_COMPONENTS),
  };
}

export const BUILTIN_DEFAULT_THEME_DEFINITION: PostCogThemeDefinition = {
  schemaVersion: PTE_SCHEMA_VERSION,
  id: 'postcog.default',
  name: 'PostCog Default',
  version: '1.0.0',
  defaultAppearance: 'light',
  appearances: {
    light: {
      colors: { ...BUILTIN_DEFAULT_LIGHT_COLORS },
      typography: { ...BUILTIN_TYPOGRAPHY },
      spacing: { ...BUILTIN_SPACING },
      density: 'comfortable',
      borders: { ...BUILTIN_BORDERS },
      elevation: structuredCloneSafe(BUILTIN_LIGHT_ELEVATION),
      states: { ...BUILTIN_STATES },
      motion: { ...BUILTIN_MOTION },
      components: structuredCloneSafe(BUILTIN_COMPONENTS),
    },
    dark: {
      colors: { ...BUILTIN_DEFAULT_DARK_COLORS },
      typography: { ...BUILTIN_TYPOGRAPHY },
      spacing: { ...BUILTIN_SPACING },
      density: 'comfortable',
      borders: { ...BUILTIN_BORDERS },
      elevation: structuredCloneSafe(BUILTIN_DARK_ELEVATION),
      states: { ...BUILTIN_STATES },
      motion: { ...BUILTIN_MOTION },
      components: structuredCloneSafe(BUILTIN_COMPONENTS),
    },
  },
};

function structuredCloneSafe<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}
