# Theme Inheritance & Deterministic Resolution

`resolveTheme()` in `packages/core/src/theme-resolver.ts` produces a complete `ResolvedTheme`
without mutating its inputs. The result also reports `selection` (the theme mode in effect) and
diagnostics.

## 1. Precedence Order (Lowest to Highest)

```text
1. PTE built-in defaults (light or dark)
2. Application theme: options.applicationTheme, or, in standalone mode only, the catalog theme
   named by the definition's defaults.themeId (passed as definitionThemeId)
3. Host theme (hostTheme, with its extends chain)
4. Permitted module overrides (moduleTheme, filtered by host policy)
5. User customization for the matching profile: global -> applications[appId] -> modules[moduleId]
```

In hosted mode `defaults.themeId` is ignored (`DEFINITION_THEME_IGNORED`): a module never selects
or replaces the host theme. Module overrides are blocked by default; the host enables categories
through `policy.moduleThemePolicy`. Blocked categories (colors, density, states, motion, elevation,
extension colors) are reported with `MODULE_OVERRIDE_BLOCKED_BY_HOST`, never dropped silently.

## 2. Theme Modes (ADR 0009)

The user's `themeMode` decides what layer 5 does. The most specific scope (module, then
application, then global) that states `themeMode` decides; a scope that only sets
`activeThemeId` implies `explicit`; with neither, the mode is `override`.

| Mode | Effect |
|---|---|
| `inherit` | Keep the inherited theme. Token-level user overrides (colors, typography, components) are ignored with `THEME_SELECTION_IGNORED`; density, appearance and reduced motion still apply. |
| `override` | Default. User token overrides apply on top of the inherited theme. `activeThemeId` is ignored with a warning. |
| `explicit` | The selected catalog theme replaces layers 2 to 4, then user overrides apply. Requires `allowUserThemeCustomization` and `allowUserFullThemeSelection` (default: true standalone, false hosted). Refused selections fall back to `override` with `CUSTOMIZATION_BLOCKED_BY_POLICY` or `THEME_NOT_FOUND`. |

`result.selection` reports `mode`, `requestedMode` (when a request was downgraded),
`explicitThemeId` and `decidedBy`.

## 3. Value Semantics & Conflict Rules

- Explicit `false` and `0` are preserved; `undefined` is absent; `null` is ignored with
  `NULL_VALUE_IGNORED`.
- Invalid colors are rejected (`INVALID_COLOR_VALUE`) and the lower layer's value is kept.
- `$colors.<token>` aliases resolve up to 4 hops. Cycles (`TOKEN_ALIAS_CYCLE`) and missing
  targets (`INVALID_TOKEN_REFERENCE`) fall back to the built-in color. Elevation `shadowColor`
  aliases are resolved after all layers.
- `extends` cycles are detected (`THEME_INHERITANCE_CYCLE`).
- Catalog lookups use own properties only, so names like `toString` are never treated as themes.

## 4. Profile & Policy Filtering

The user customization applies only when `userCustomization.profileId === hostContext.profileId`
(otherwise `PROFILE_SCOPE_MISMATCH`). Host policy and the definition's `customizationPolicy` both
gate user theme, color and density changes. Corner presets map to `borders.radii`.

## 5. Theme Catalogs in the Store

`PteConfigurationStore` keeps trusted themes (registered by the application or host) apart from
imported themes. An import can never replace a trusted id (`THEME_ID_RESERVED`), is not activated
unless asked (`{ activate: true }`), and the imported catalog is capped (32 by default,
`THEME_CATALOG_FULL`). `previewTheme` / `commitPreview` / `cancelPreview`, `activateTheme`,
`removeImportedTheme` and the reset functions give preview, activation and recovery.
