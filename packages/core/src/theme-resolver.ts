import {
  CustomizationScopePreferences,
  ModuleThemeOverridePolicy,
  PartialThemeAppearance,
  PostCogHostContextData,
  PostCogThemeDefinition,
  PostCogUserCustomization,
  ResolvedTheme,
  ThemeAppearanceMode,
  ThemeColorTokens,
  ThemeComponentOverrides,
  UiCustomizationPolicySpec,
} from '@postcog/schemas';
import { createBuiltinResolvedTheme } from './builtin-themes';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { createNullRecord, getOwn, hasOwn } from './safe-lookup';
import { isValidColorTokenOrAlias, isValidConcreteColor } from './validator';

export interface ResolveThemeOptions {
  hostContext: PostCogHostContextData;
  applicationTheme?: PostCogThemeDefinition;
  hostTheme?: PostCogThemeDefinition;
  moduleTheme?: PostCogThemeDefinition;
  userCustomization?: PostCogUserCustomization;
  themeCatalog?: Record<string, PostCogThemeDefinition>;
  uiCustomizationPolicy?: UiCustomizationPolicySpec;
  appId?: string;
  moduleId?: string;
}

export interface ResolveThemeResult {
  theme: ResolvedTheme;
  diagnostics: PteDiagnostic[];
}

const ACCENT_COLOR_KEYS = new Set<keyof ThemeColorTokens>(['accent', 'accentMuted', 'accentPressed']);
const SURFACE_COLOR_KEYS = new Set<keyof ThemeColorTokens>([
  'canvas',
  'surface',
  'surfaceElevated',
  'surfaceMuted',
]);

function recordNullIgnored(path: string, diagnostics: PteDiagnostic[]): void {
  diagnostics.push(
    createDiagnostic(
      'NULL_VALUE_IGNORED',
      'warning',
      path,
      'Null token value treated as unset; preserving inherited default.'
    )
  );
}

function mergeDefinedNumber(
  current: number,
  candidate: unknown,
  path: string,
  diagnostics: PteDiagnostic[]
): number {
  if (candidate === undefined) return current;
  if (candidate === null) {
    recordNullIgnored(path, diagnostics);
    return current;
  }
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate;
  }
  return current;
}

function mergeDefinedBoolean(
  current: boolean,
  candidate: unknown,
  path: string,
  diagnostics: PteDiagnostic[]
): boolean {
  if (candidate === undefined) return current;
  if (candidate === null) {
    recordNullIgnored(path, diagnostics);
    return current;
  }
  if (typeof candidate === 'boolean') {
    return candidate;
  }
  return current;
}

function mergeDefinedString(
  current: string,
  candidate: unknown,
  path: string,
  diagnostics: PteDiagnostic[]
): string {
  if (candidate === undefined) return current;
  if (candidate === null) {
    recordNullIgnored(path, diagnostics);
    return current;
  }
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate;
  }
  return current;
}

function applyPartialAppearance(
  target: ResolvedTheme,
  partial: PartialThemeAppearance | undefined,
  layerPath: string,
  diagnostics: PteDiagnostic[]
): void {
  if (!partial) return;

  if (partial.colors) {
    for (const key of Object.keys(target.colors) as Array<keyof ThemeColorTokens>) {
      const candidate = (partial.colors as Record<string, unknown>)[key];
      if (candidate === undefined) continue;
      if (candidate === null) {
        recordNullIgnored(`${layerPath}.colors.${key}`, diagnostics);
        continue;
      }
      if (typeof candidate === 'string' && isValidColorTokenOrAlias(candidate)) {
        target.colors[key] = candidate.trim();
      } else {
        diagnostics.push(
          createDiagnostic(
            'INVALID_COLOR_VALUE',
            'warning',
            `${layerPath}.colors.${key}`,
            `Rejected invalid color token "${String(candidate)}"; keeping inherited value.`
          )
        );
      }
    }
  }

  if (partial.typography) {
    const t = partial.typography;
    target.typography.fontFamilySans = mergeDefinedString(
      target.typography.fontFamilySans,
      t.fontFamilySans,
      `${layerPath}.typography.fontFamilySans`,
      diagnostics
    );
    target.typography.fontFamilyMono = mergeDefinedString(
      target.typography.fontFamilyMono,
      t.fontFamilyMono,
      `${layerPath}.typography.fontFamilyMono`,
      diagnostics
    );
    target.typography.scaleMultiplier = mergeDefinedNumber(
      target.typography.scaleMultiplier,
      t.scaleMultiplier,
      `${layerPath}.typography.scaleMultiplier`,
      diagnostics
    );
    if (t.sizes) {
      for (const k of Object.keys(target.typography.sizes) as Array<keyof ResolvedTheme['typography']['sizes']>) {
        target.typography.sizes[k] = mergeDefinedNumber(
          target.typography.sizes[k],
          (t.sizes as Record<string, unknown>)[k],
          `${layerPath}.typography.sizes.${k}`,
          diagnostics
        );
      }
    }
    if (t.lineHeights) {
      for (const k of Object.keys(target.typography.lineHeights) as Array<keyof ResolvedTheme['typography']['lineHeights']>) {
        target.typography.lineHeights[k] = mergeDefinedNumber(
          target.typography.lineHeights[k],
          (t.lineHeights as Record<string, unknown>)[k],
          `${layerPath}.typography.lineHeights.${k}`,
          diagnostics
        );
      }
    }
  }

  if (partial.spacing) {
    for (const k of Object.keys(target.spacing) as Array<keyof ResolvedTheme['spacing']>) {
      target.spacing[k] = mergeDefinedNumber(
        target.spacing[k],
        (partial.spacing as Record<string, unknown>)[k],
        `${layerPath}.spacing.${k}`,
        diagnostics
      );
    }
  }

  if (partial.density === null) {
    recordNullIgnored(`${layerPath}.density`, diagnostics);
  } else if (partial.density !== undefined) {
    target.density = partial.density;
  }

  if (partial.borders?.widths) {
    for (const k of Object.keys(target.borders.widths) as Array<keyof ResolvedTheme['borders']['widths']>) {
      target.borders.widths[k] = mergeDefinedNumber(
        target.borders.widths[k],
        (partial.borders.widths as Record<string, unknown>)[k],
        `${layerPath}.borders.widths.${k}`,
        diagnostics
      );
    }
  }
  if (partial.borders?.radii) {
    for (const k of Object.keys(target.borders.radii) as Array<keyof ResolvedTheme['borders']['radii']>) {
      target.borders.radii[k] = mergeDefinedNumber(
        target.borders.radii[k],
        (partial.borders.radii as Record<string, unknown>)[k],
        `${layerPath}.borders.radii.${k}`,
        diagnostics
      );
    }
  }

  if (partial.elevation) {
    for (const level of Object.keys(target.elevation) as Array<keyof ResolvedTheme['elevation']>) {
      const spec = (partial.elevation as Record<string, unknown>)[level];
      if (spec === undefined) continue;
      if (spec === null) {
        recordNullIgnored(`${layerPath}.elevation.${level}`, diagnostics);
        continue;
      }
      if (typeof spec === 'object') {
        const s = spec as Record<string, unknown>;
        const current = target.elevation[level];
        if (typeof s.shadowColor === 'string' && isValidColorTokenOrAlias(s.shadowColor)) {
          current.shadowColor = s.shadowColor.trim();
        }
        current.shadowOpacity = mergeDefinedNumber(
          current.shadowOpacity,
          s.shadowOpacity,
          `${layerPath}.elevation.${level}.shadowOpacity`,
          diagnostics
        );
        current.shadowRadius = mergeDefinedNumber(
          current.shadowRadius,
          s.shadowRadius,
          `${layerPath}.elevation.${level}.shadowRadius`,
          diagnostics
        );
        current.shadowOffsetY = mergeDefinedNumber(
          current.shadowOffsetY,
          s.shadowOffsetY,
          `${layerPath}.elevation.${level}.shadowOffsetY`,
          diagnostics
        );
        current.elevation = mergeDefinedNumber(
          current.elevation,
          s.elevation,
          `${layerPath}.elevation.${level}.elevation`,
          diagnostics
        );
      }
    }
  }

  if (partial.states) {
    target.states.pressedOpacity = mergeDefinedNumber(
      target.states.pressedOpacity,
      partial.states.pressedOpacity,
      `${layerPath}.states.pressedOpacity`,
      diagnostics
    );
    target.states.disabledOpacity = mergeDefinedNumber(
      target.states.disabledOpacity,
      partial.states.disabledOpacity,
      `${layerPath}.states.disabledOpacity`,
      diagnostics
    );
    target.states.focusRingWidth = mergeDefinedNumber(
      target.states.focusRingWidth,
      partial.states.focusRingWidth,
      `${layerPath}.states.focusRingWidth`,
      diagnostics
    );
    target.states.focusRingOffset = mergeDefinedNumber(
      target.states.focusRingOffset,
      partial.states.focusRingOffset,
      `${layerPath}.states.focusRingOffset`,
      diagnostics
    );
  }

  if (partial.motion) {
    target.motion.reducedMotion = mergeDefinedBoolean(
      target.motion.reducedMotion,
      partial.motion.reducedMotion,
      `${layerPath}.motion.reducedMotion`,
      diagnostics
    );
    target.motion.durationFastMs = mergeDefinedNumber(
      target.motion.durationFastMs,
      partial.motion.durationFastMs,
      `${layerPath}.motion.durationFastMs`,
      diagnostics
    );
    target.motion.durationNormalMs = mergeDefinedNumber(
      target.motion.durationNormalMs,
      partial.motion.durationNormalMs,
      `${layerPath}.motion.durationNormalMs`,
      diagnostics
    );
  }

  if (partial.components) {
    for (const compKey of Object.keys(target.components) as Array<keyof ThemeComponentOverrides>) {
      const override = partial.components[compKey];
      if (!override) continue;
      target.components[compKey] = {
        ...target.components[compKey],
        ...(override.radiusKey !== undefined ? { radiusKey: override.radiusKey } : {}),
        ...(override.borderWidthKey !== undefined ? { borderWidthKey: override.borderWidthKey } : {}),
        ...(override.paddingKey !== undefined ? { paddingKey: override.paddingKey } : {}),
        ...(override.elevationKey !== undefined ? { elevationKey: override.elevationKey } : {}),
      };
    }
  }
}

function collectInheritanceChain(
  leafTheme: PostCogThemeDefinition,
  catalog: Record<string, PostCogThemeDefinition>,
  diagnostics: PteDiagnostic[]
): PostCogThemeDefinition[] {
  const visited = new Set<string>();
  const chain: PostCogThemeDefinition[] = [];
  let current: PostCogThemeDefinition | undefined = leafTheme;

  while (current) {
    if (visited.has(current.id)) {
      diagnostics.push(
        createDiagnostic(
          'THEME_INHERITANCE_CYCLE',
          'error',
          `$.theme(${current.id}).extends`,
          `Theme inheritance cycle detected involving "${current.id}".`
        )
      );
      break;
    }
    visited.add(current.id);
    chain.unshift(current);
    if (!current.extends) {
      break;
    }
    const parent: PostCogThemeDefinition | undefined = getOwn(catalog, current.extends);
    if (!parent) {
      if (current.extends !== 'postcog.default') {
        diagnostics.push(
          createDiagnostic(
            'THEME_EXTENDS_NOT_FOUND',
            'warning',
            `$.theme(${current.id}).extends`,
            `Base theme "${current.extends}" was not found in themeCatalog; inheriting built-in defaults.`
          )
        );
      }
      break;
    }
    current = parent;
  }

  return chain;
}

function filterModuleAppearanceByPolicy(
  partial: PartialThemeAppearance | undefined,
  policy: ModuleThemeOverridePolicy | undefined,
  diagnostics: PteDiagnostic[]
): PartialThemeAppearance | undefined {
  if (!partial) return undefined;

  if (!policy || !policy.allowModuleThemeOverrides) {
    diagnostics.push(
      createDiagnostic(
        'MODULE_OVERRIDE_BLOCKED_BY_HOST',
        'warning',
        '$.moduleTheme',
        'Module theme overrides are disallowed by host policy.'
      )
    );
    return undefined;
  }

  const filtered: PartialThemeAppearance = {};
  const allowedColorSet = policy.allowedColorTokens ? new Set(policy.allowedColorTokens) : null;

  if (partial.colors) {
    const allowedColors: Partial<ThemeColorTokens> = {};
    for (const [key, value] of Object.entries(partial.colors) as Array<[keyof ThemeColorTokens, string]>) {
      const permitted =
        (allowedColorSet && allowedColorSet.has(key)) ||
        (policy.allowAccentOverride === true && ACCENT_COLOR_KEYS.has(key)) ||
        (policy.allowSurfaceOverride === true && SURFACE_COLOR_KEYS.has(key));

      if (permitted) {
        allowedColors[key] = value;
      } else {
        diagnostics.push(
          createDiagnostic(
            'MODULE_OVERRIDE_BLOCKED_BY_HOST',
            'warning',
            `$.moduleTheme.colors.${key}`,
            `Module override for color token "${key}" blocked by host policy.`
          )
        );
      }
    }
    if (Object.keys(allowedColors).length > 0) {
      filtered.colors = allowedColors;
    }
  }

  if (partial.typography) {
    if (policy.allowTypographyOverride) {
      filtered.typography = partial.typography;
    } else {
      diagnostics.push(
        createDiagnostic(
          'MODULE_OVERRIDE_BLOCKED_BY_HOST',
          'warning',
          '$.moduleTheme.typography',
          'Module typography override blocked by host policy.'
        )
      );
    }
  }

  if (partial.spacing) {
    if (policy.allowSpacingOverride) {
      filtered.spacing = partial.spacing;
    } else {
      diagnostics.push(
        createDiagnostic(
          'MODULE_OVERRIDE_BLOCKED_BY_HOST',
          'warning',
          '$.moduleTheme.spacing',
          'Module spacing override blocked by host policy.'
        )
      );
    }
  }

  if (partial.borders) {
    if (policy.allowBorderOverride) {
      filtered.borders = partial.borders;
    } else {
      diagnostics.push(
        createDiagnostic(
          'MODULE_OVERRIDE_BLOCKED_BY_HOST',
          'warning',
          '$.moduleTheme.borders',
          'Module border override blocked by host policy.'
        )
      );
    }
  }

  if (partial.components) {
    if (policy.allowComponentStyleOverride) {
      filtered.components = partial.components;
    } else {
      diagnostics.push(
        createDiagnostic(
          'MODULE_OVERRIDE_BLOCKED_BY_HOST',
          'warning',
          '$.moduleTheme.components',
          'Module component style override blocked by host policy.'
        )
      );
    }
  }

  return filtered;
}

function resolveColorAliases(
  resolved: ResolvedTheme,
  fallbackColors: ThemeColorTokens,
  diagnostics: PteDiagnostic[]
): void {
  const colorKeys = Object.keys(resolved.colors) as Array<keyof ThemeColorTokens>;
  const aliasRegex = /^\$colors\.([a-zA-Z0-9_]+)$/;

  const resolveSingle = (key: keyof ThemeColorTokens): string => {
    let current = resolved.colors[key];
    const visited = new Set<string>([key]);

    for (let hop = 0; hop < 4; hop += 1) {
      const match = aliasRegex.exec(current);
      if (!match) {
        if (!isValidConcreteColor(current)) {
          diagnostics.push(
            createDiagnostic(
              'INVALID_COLOR_VALUE',
              'warning',
              `$.colors.${key}`,
              `Invalid resolved color "${current}"; falling back to default.`
            )
          );
          return fallbackColors[key];
        }
        return current;
      }
      const targetKey = match[1] as keyof ThemeColorTokens;
      if (!hasOwn(resolved.colors, targetKey)) {
        diagnostics.push(
          createDiagnostic(
            'INVALID_TOKEN_REFERENCE',
            'warning',
            `$.colors.${key}`,
            `Unknown color token alias "$colors.${targetKey}"; falling back to default.`
          )
        );
        return fallbackColors[key];
      }
      if (visited.has(targetKey)) {
        diagnostics.push(
          createDiagnostic(
            'TOKEN_ALIAS_CYCLE',
            'warning',
            `$.colors.${key}`,
            `Color token alias cycle detected at "$colors.${targetKey}"; falling back to default.`
          )
        );
        return fallbackColors[key];
      }
      visited.add(targetKey);
      current = resolved.colors[targetKey];
    }

    diagnostics.push(
      createDiagnostic(
        'TOKEN_ALIAS_CYCLE',
        'warning',
        `$.colors.${key}`,
        `Color token alias depth exceeded for "${key}"; falling back to default.`
      )
    );
    return fallbackColors[key];
  };

  const finalized: Partial<ThemeColorTokens> = {};
  for (const key of colorKeys) {
    finalized[key] = resolveSingle(key);
  }
  resolved.colors = finalized as ThemeColorTokens;
}

function applyUserScopePreferences(
  target: ResolvedTheme,
  scope: CustomizationScopePreferences | undefined,
  scopePath: string,
  allowThemeCustomization: boolean,
  allowColorOverrides: boolean,
  allowDensityOverride: boolean,
  catalog: Record<string, PostCogThemeDefinition>,
  appearance: ThemeAppearanceMode,
  diagnostics: PteDiagnostic[]
): void {
  if (!scope) return;

  if (scope.activeThemeId !== undefined) {
    if (!allowThemeCustomization) {
      diagnostics.push(
        createDiagnostic(
          'CUSTOMIZATION_BLOCKED_BY_POLICY',
          'warning',
          `${scopePath}.activeThemeId`,
          'User theme selection blocked by host or UI policy.'
        )
      );
    } else {
      const selected = getOwn(catalog, scope.activeThemeId);
      if (selected) {
        const chain = collectInheritanceChain(selected, catalog, diagnostics);
        for (const item of chain) {
          applyPartialAppearance(target, item.appearances[appearance], `${scopePath}.activeThemeId(${item.id})`, diagnostics);
        }
        target.themeId = selected.id;
        target.themeName = selected.name;
      }
    }
  }

  if (scope.colorOverrides) {
    if (!allowThemeCustomization || !allowColorOverrides) {
      diagnostics.push(
        createDiagnostic(
          'CUSTOMIZATION_BLOCKED_BY_POLICY',
          'warning',
          `${scopePath}.colorOverrides`,
          'User color overrides blocked by policy.'
        )
      );
    } else {
      applyPartialAppearance(
        target,
        { colors: scope.colorOverrides },
        `${scopePath}.colorOverrides`,
        diagnostics
      );
    }
  }

  if (scope.density !== undefined) {
    if (!allowDensityOverride) {
      diagnostics.push(
        createDiagnostic(
          'CUSTOMIZATION_BLOCKED_BY_POLICY',
          'warning',
          `${scopePath}.density`,
          'User density override blocked by policy.'
        )
      );
    } else {
      target.density = scope.density;
    }
  }

  if (scope.typography?.scaleMultiplier !== undefined) {
    target.typography.scaleMultiplier = mergeDefinedNumber(
      target.typography.scaleMultiplier,
      scope.typography.scaleMultiplier,
      `${scopePath}.typography.scaleMultiplier`,
      diagnostics
    );
  }

  if (scope.reducedMotion !== undefined) {
    target.motion.reducedMotion = mergeDefinedBoolean(
      target.motion.reducedMotion,
      scope.reducedMotion,
      `${scopePath}.reducedMotion`,
      diagnostics
    );
  }

  if (scope.componentStyling?.cornerStyle) {
    const cornerStyle = scope.componentStyling.cornerStyle;
    if (cornerStyle === 'sharp') {
      target.borders.radii = { none: 0, sm: 2, md: 2, lg: 4, pill: 8 };
    } else if (cornerStyle === 'rounded') {
      target.borders.radii = { none: 0, sm: 4, md: 8, lg: 12, pill: 999 };
    } else if (cornerStyle === 'pill') {
      target.borders.radii = { none: 0, sm: 8, md: 16, lg: 20, pill: 999 };
    }
  }
}

/**
 * Resolves the effective theme deterministically according to the 5-layer precedence:
 * 1. PTE built-in defaults
 * 2. Application-provided defaults
 * 3. Active host theme (with extends inheritance + cycle detection)
 * 4. Permitted module-specific overrides (governed by host policy)
 * 5. User customization (profile-scoped: global -> application -> module)
 */
export function resolveTheme(options: ResolveThemeOptions): ResolveThemeResult {
  const diagnostics: PteDiagnostic[] = [];
  const catalog = createNullRecord<PostCogThemeDefinition>();
  for (const [id, theme] of Object.entries(options.themeCatalog ?? {})) {
    catalog[id] = theme;
  }
  if (options.applicationTheme) catalog[options.applicationTheme.id] = options.applicationTheme;
  if (options.hostTheme) catalog[options.hostTheme.id] = options.hostTheme;

  // Determine effective appearance mode without violating profile isolation
  let appearance: ThemeAppearanceMode = options.hostContext.appearance;
  const userMatchesProfile =
    !options.userCustomization || options.userCustomization.profileId === options.hostContext.profileId;

  if (!userMatchesProfile && options.userCustomization) {
    diagnostics.push(
      createDiagnostic(
        'PROFILE_SCOPE_MISMATCH',
        'warning',
        '$.userCustomization.profileId',
        `Ignored user customization for profile "${options.userCustomization.profileId}" because active host profile is "${options.hostContext.profileId}".`
      )
    );
  }

  const allowUserTheme =
    (options.hostContext.policy.allowUserThemeCustomization ?? true) &&
    (options.uiCustomizationPolicy?.allowThemeOverride ?? true);
  const allowUserColors =
    allowUserTheme && (options.hostContext.policy.allowUserColorOverrides ?? true);
  const allowUserDensity =
    (options.hostContext.policy.allowUserDensityOverride ?? true) &&
    (options.uiCustomizationPolicy?.allowDensityOverride ?? true);

  if (userMatchesProfile && options.userCustomization && allowUserTheme) {
    const moduleScope = options.moduleId ? getOwn(options.userCustomization.modules, options.moduleId) : undefined;
    const appScope = options.appId ? getOwn(options.userCustomization.applications, options.appId) : undefined;
    const userAppearance =
      moduleScope?.appearance ?? appScope?.appearance ?? options.userCustomization.global?.appearance;
    if (userAppearance === 'light' || userAppearance === 'dark') {
      appearance = userAppearance;
    }
  }

  // Layer 1: PTE built-in defaults
  const baseline = createBuiltinResolvedTheme(appearance);
  const resolved = createBuiltinResolvedTheme(appearance);

  // Layer 2: Application-provided defaults
  if (options.applicationTheme) {
    const chain = collectInheritanceChain(options.applicationTheme, catalog, diagnostics);
    for (const item of chain) {
      applyPartialAppearance(resolved, item.appearances[appearance], `$.applicationTheme(${item.id})`, diagnostics);
    }
    resolved.themeId = options.applicationTheme.id;
    resolved.themeName = options.applicationTheme.name;
  }

  // Layer 3: Active host theme
  if (options.hostTheme) {
    const chain = collectInheritanceChain(options.hostTheme, catalog, diagnostics);
    for (const item of chain) {
      applyPartialAppearance(resolved, item.appearances[appearance], `$.hostTheme(${item.id})`, diagnostics);
    }
    resolved.themeId = options.hostTheme.id;
    resolved.themeName = options.hostTheme.name;
  }

  // Layer 4: Permitted module-specific overrides
  if (options.moduleTheme) {
    if (options.hostContext.mode === 'standalone') {
      applyPartialAppearance(resolved, options.moduleTheme.appearances[appearance], '$.moduleTheme', diagnostics);
    } else {
      const filtered = filterModuleAppearanceByPolicy(
        options.moduleTheme.appearances[appearance],
        options.hostContext.policy.moduleThemePolicy,
        diagnostics
      );
      applyPartialAppearance(resolved, filtered, '$.moduleTheme', diagnostics);
    }
  }

  // Layer 5: User customization (global -> application -> module)
  if (userMatchesProfile && options.userCustomization) {
    applyUserScopePreferences(
      resolved,
      options.userCustomization.global,
      '$.userCustomization.global',
      allowUserTheme,
      allowUserColors,
      allowUserDensity,
      catalog,
      appearance,
      diagnostics
    );

    const appScopePrefs = options.appId ? getOwn(options.userCustomization.applications, options.appId) : undefined;
    if (appScopePrefs) {
      applyUserScopePreferences(
        resolved,
        appScopePrefs,
        `$.userCustomization.applications.${options.appId}`,
        allowUserTheme,
        allowUserColors,
        allowUserDensity,
        catalog,
        appearance,
        diagnostics
      );
    }

    const moduleScopePrefs = options.moduleId ? getOwn(options.userCustomization.modules, options.moduleId) : undefined;
    if (moduleScopePrefs) {
      applyUserScopePreferences(
        resolved,
        moduleScopePrefs,
        `$.userCustomization.modules.${options.moduleId}`,
        allowUserTheme,
        allowUserColors,
        allowUserDensity,
        catalog,
        appearance,
        diagnostics
      );
    }
  }

  // Density spacing scaling when density changed without explicit spacing override
  if (resolved.density === 'compact') {
    resolved.spacing = {
      none: 0,
      xs: Math.max(2, Math.round(resolved.spacing.xs * 0.75)),
      sm: Math.max(4, Math.round(resolved.spacing.sm * 0.75)),
      md: Math.max(6, Math.round(resolved.spacing.md * 0.75)),
      lg: Math.max(10, Math.round(resolved.spacing.lg * 0.75)),
      xl: Math.max(14, Math.round(resolved.spacing.xl * 0.75)),
      xxl: Math.max(18, Math.round(resolved.spacing.xxl * 0.75)),
    };
  } else if (resolved.density === 'spacious') {
    resolved.spacing = {
      none: 0,
      xs: Math.round(resolved.spacing.xs * 1.25),
      sm: Math.round(resolved.spacing.sm * 1.25),
      md: Math.round(resolved.spacing.md * 1.25),
      lg: Math.round(resolved.spacing.lg * 1.25),
      xl: Math.round(resolved.spacing.xl * 1.25),
      xxl: Math.round(resolved.spacing.xxl * 1.25),
    };
  }

  resolveColorAliases(resolved, baseline.colors, diagnostics);

  // Apply typography scale multiplier cleanly to sizes and lineHeights
  const scale = resolved.typography.scaleMultiplier;
  if (scale !== 1.0) {
    for (const key of Object.keys(resolved.typography.sizes) as Array<keyof ResolvedTheme['typography']['sizes']>) {
      resolved.typography.sizes[key] = Math.round(resolved.typography.sizes[key] * scale);
      resolved.typography.lineHeights[key] = Math.round(resolved.typography.lineHeights[key] * scale);
    }
  }

  return {
    theme: resolved,
    diagnostics,
  };
}
