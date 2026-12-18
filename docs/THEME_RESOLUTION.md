# Theme Inheritance & Deterministic Resolution

`resolveTheme()` in `packages/core/src/theme-resolver.ts` produces a complete, immutable `ResolvedTheme` without ever mutating input objects.

## 1. Precedence Order (Lowest to Highest)

```text
1. PTE built-in defaults (postcog.default, light or dark)
2. Application-provided defaults (applicationTheme, resolving extends chain)
3. Active host theme (hostTheme, resolving extends chain)
4. Permitted module-specific overrides (moduleTheme, filtered by host policy)
5. User customization (profile-matched: global -> applications[appId] -> modules[moduleId])
```

In **standalone mode**, `hostTheme` is typically omitted and `moduleTheme` (if supplied) is unrestricted because the application is its own host.

In **hosted mode**, `hostTheme` establishes the host's active look and feel, and `moduleTheme` overrides are **blocked by default** unless `hostContext.policy.moduleThemePolicy` explicitly enables `allowModuleThemeOverrides` and specific categories (such as `allowAccentOverride: true` or `allowedColorTokens`). Disallowed tokens emit `MODULE_OVERRIDE_BLOCKED_BY_HOST` warnings and are ignored.

## 2. Value Semantics & Conflict Rules

- **Explicit `false` and `0`**: Always preserved (for example `reducedMotion: false` or `focusRingWidth: 0`).
- **`undefined`**: Treated as absent; inherited value from the lower layer remains intact.
- **`null`**: Treated as unset (`NULL_VALUE_IGNORED` warning); does not erase a valid inherited token.
- **Invalid color values**: Rejected (`INVALID_COLOR_VALUE` warning); prior valid layer color is retained.
- **Color token aliases**: Colors in theme definitions may reference `$colors.<tokenName>`. Aliases resolve up to 4 hops; cycles (`TOKEN_ALIAS_CYCLE`) or missing targets (`INVALID_TOKEN_REFERENCE`) fall back to the built-in default color for that token.
- **`extends` cycle detection**: `collectInheritanceChain()` tracks visited theme IDs in a `Set<string>`. If a cycle is detected, `THEME_INHERITANCE_CYCLE` is recorded and traversal halts safely without infinite recursion.

## 3. Profile & Policy Filtering for User Overrides

Before applying `userCustomization`, `resolveTheme()` verifies `userCustomization.profileId === hostContext.profileId`. On mismatch, the entire customization object is ignored and `PROFILE_SCOPE_MISMATCH` is emitted.

Within a matching profile:
- `global` overrides apply first, followed by `applications[appId]`, followed by `modules[moduleId]`.
- `allowUserThemeCustomization`, `allowUserColorOverrides`, and `allowUserDensityOverride` from both the host policy and the UI's `customizationPolicy` gate which user fields take effect.
- Corner style presets (`sharp`, `rounded`, `pill`) map deterministically to `borders.radii` without breaking component layout.
