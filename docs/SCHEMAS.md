# Schema Contracts & Versioning (`1.1.0`)

PTE has four JSON contracts. The JSON Schema objects in `packages/schemas/src/*.schema.ts` are
authoritative; the `.json` files under `packages/schemas/schemas/` are generated from them by
`npm run build`. TypeScript mirrors live in `packages/schemas/src/types.ts`.

The TypeScript mirrors are still written by hand. `tests/stage2/schema-type-drift.test.ts`
compares them with the schemas, using the TypeScript compiler API. It fails when either side
has a property the other lacks, when required and optional disagree, when enum values differ,
or when primitive types differ. It also fails when the emitted `.json` files are out of date.
Deliberate differences must be listed, each with a reason, in the test's `KNOWN_DIFFERENCES`;
the list is empty today. Generating the types from the schemas remains a future improvement.

## 1. JSON Schema Dialect

- Draft 2020-12, validated at runtime by `@cfworker/json-schema` (no `eval`, no code generation).
- Known objects set `additionalProperties: false` so typos fail with a path diagnostic.
- Every validator runs `inspectUntrustedInput()` first (size, depth, node budget, array length,
  cycle detection, unsafe property names, string policy). See `SECURITY_AND_PRIVACY.md`.

## 2. Configuration Contracts

### A. UI definition (`postcog.ui.json`)

Required: `schemaVersion`, `id`, `kind` (`application | module | hybrid`), `title`, `version`, `screens`.

Added in 1.1 (all optional):

| Property | Effect |
|---|---|
| `titleKey`, `descriptionKey`, and `*Key` siblings of every visible string (`labelKey`, `placeholderKey`, `helperTextKey`, `textKey`, accessibility `labelKey`/`hintKey`, confirmation `titleKey`/`messageKey`/`confirmLabelKey`/`cancelLabelKey`, option `labelKey`, tab and group `labelKey`) | Localization keys resolved by the host translator, then `strings`, then the literal fallback (ADR 0010). |
| `strings` | Bundled translations: `{ "<language tag>": { "<key>": "text" } }`. |
| `inputs` | Shared input definitions keyed by state key; authoritative over per-field constraints (ADR 0007). |
| `requiredFeatures`, `requiredExtensions` | The definition is rejected when this engine or host lacks one (`REQUIRED_FEATURE_UNSUPPORTED`, `REQUIRED_EXTENSION_UNSUPPORTED`). |
| node `required` | An unsupported or degraded required node blocks its screen's actions (`SCREEN_DEGRADED`) and shows a banner. |
| node `displayWhen` | Presentation-only condition (hides without making the value irrelevant). |
| node `customProps` | Typed properties for custom components, checked against host-registered prop schemas (`componentPropSchemas`). |
| field `optionsSource` | Options supplied at runtime by the host (`optionSources`); a missing source reports `OPTION_SOURCE_MISSING`. |
| field `readOnly` | 1.1 (Stage 3A). The value is shown and announced but the user cannot change it; unlike a disabled field it is not greyed out. Text inputs are not editable, toggles and options do not respond, and a slider offers no drag, tap, buttons or adjust actions. A change to read-only during a slider drag discards the drag. The host can still set the value. |
| `props.icon` (`ResourceRef {kind: icon|image|asset, id}`) | Typed resource reference; the host maps ids to resources. Never a URL. |
| confirmation `confirmLabel`, `cancelLabel` | Button text for the confirmation step. |

Properties that existed in 1.0 and now have runtime behaviour (PTE-AUD-012, ADR 0013):

| Property | Runtime behaviour |
|---|---|
| `action.confirmationRequired` | Dispatch fails closed without confirmation; the renderer shows an inline step or calls the host's `onConfirmAction`. |
| `navigation.groups` | `tree.navigationGroups`: localized label, visible screen ids, `collapsed` from the user's `navigationPreferences.collapsedGroupIds`. The host renders them. |
| `navigation.tabs[].badgeBinding` | `tree.visibleTabs[].badge`: a finite number or a non-empty string (max 16 characters) from state. |
| root `requiredCapabilities` | `tree.availability`; when any is missing or unauthorized, every action is refused (`UI_UNAVAILABLE`) and the renderer shows a banner. |
| root `optionalCapabilities` | `tree.optionalCapabilities`: informational map of capability to granted. |
| `responsive.columns` | Column grid for `vstack`/`hstack`. Width classes: compact < 600, regular < 840, expanded ≥ 840 (density-independent pixels). Compact defaults to one column. |
| `defaults.themeId` | Standalone: the catalog theme used as the application layer when no `applicationTheme` is passed. Hosted: ignored with `DEFINITION_THEME_IGNORED`. |
| `customization.optional` | Deprecated alias of `customization.hideable` (`DEPRECATED_FIELD` warning); `hideable` wins when both are set. |
| `navigationPreferences.preferredTabId` | Landing order: explicit `activeScreenId` > `defaultLandingScreenId` > preferred tab's screen > `defaults.defaultScreenId`. |
| `extensions` (every level) | Opaque. PTE validates the key format and the string policy, preserves the content, and never interprets it. |

### B. Theme definition (`postcog.theme.json`)

Complete or partial `appearances.light` / `appearances.dark` token sets, `extends` chains and
`$colors.<token>` aliases. 1.1 adds `extensionColors`: namespaced semantic colors
(`namespace.token`, for example `chat.userBubble`) that hosts and applications can read from
`ResolvedTheme.extensionColors`. Modules may override them only under the host's
`allowExtensionColorOverride` or `allowedExtensionColors` policy.

1.1 also adds `typography.weights` (`regular`, `medium`, `semibold`, `bold`). Each value is one of
React Native's numeric weights, `'100'` to `'900'`. Roles a theme leaves out keep the built-in
values `400`, `500`, `600` and `700`. The built-in `postcog.default` definition and every theme
under `themes/` validate against this schema. `tests/stage2/theme-contract.test.ts` checks each
one through an export and import round trip.

### C. User customization (`postcog.user.json`)

Profile-scoped preferences with `global`, `applications[appId]` and `modules[moduleId]` scopes.
1.1 adds `themeMode` (`inherit | override | explicit`, ADR 0009). Persistence is outside core:
see `@postcog/persistence` (ADR 0012).

### D. Host context (`PostCogHostContextData`)

Required: `mode` (`standalone | hosted`), `profileId`, `appearance`, `capabilities`, `policy`.
1.1 adds `language`, `fallbackLanguage` and the policy flags `allowUserFullThemeSelection`,
`allowExtensionColorOverride`, `allowedExtensionColors`.

## 3. Compatibility Contract (ADR 0006)

| Document version | Validation | Result |
|---|---|---|
| Same major, minor ≤ engine (`1.0.x`, `1.1.x`) | Strict | Unknown properties are errors. |
| Same major, newer minor (`1.2.0`+) | Tolerant | `SCHEMA_VERSION_MINOR_NEWER` warning; see below. |
| Other major | Rejected | `UNSUPPORTED_SCHEMA_VERSION`. |

Tolerant mode normalizes a copy for runtime use and keeps the sanitized original:

- Unknown **presentation** properties are dropped from the runtime copy (`UNKNOWN_FIELD_IGNORED`).
- Unknown properties under **action bindings, field bindings, input definitions, visibility
  conditions, customization or customization policy**, and unknown condition kinds, are never
  interpreted permissively (`UNSUPPORTED_SEMANTICS`): the owning node is degraded, rendered as a
  visible unavailable placeholder and its action is refused. A degraded header action is removed.
  An unknown customization-policy property turns every customization flag off.
- Unknown component **types** become `pte:unsupported` placeholders (`originalType` retained).
  When the node is `required`, its screen's actions are blocked.
- `ValidationResult.value` is the normalized runtime document; `ValidationResult.source` is the
  original. Persist and export `source` so newer fields survive a round trip
  (`PteConfigurationStore.exportUiJson()` and `@postcog/persistence` do this).

Types starting with `pte:` are reserved for the engine.

## 4. Migration Policy

- `schemaVersion` is strict `MAJOR.MINOR.PATCH`.
- A future `2.0.0` is migrated by explicit pure adapter functions applied before validation;
  stored documents are never rewritten in place.
- `@postcog/persistence` leaves records from newer engines (newer record format or unsupported
  schema major) untouched instead of quarantining them.
