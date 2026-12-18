# Schema Contracts & Versioning (`1.0.0`)

## 1. JSON Schema Dialect

All PTE schemas target **JSON Schema Draft 2020-12** (`https://json-schema.org/draft/2020-12/schema`) and are validated deterministically by `@cfworker/json-schema` (`shortCircuit = false`) inside `@postcog/core`.

Generated standalone schema files are emitted on build to:
- `packages/schemas/schemas/postcog.ui.schema.json`
- `packages/schemas/schemas/postcog.theme.schema.json`
- `packages/schemas/schemas/postcog.user.schema.json`
- `packages/schemas/schemas/postcog.host-context.schema.json`

## 2. Configuration Contracts

### A. UI Definition (`postcog.ui.json`)
- **Required fields**: `schemaVersion`, `id`, `kind` (`application | module | hybrid`), `title`, `version`, `screens`.
- **Stable identifiers**: Every screen, shell, tab, navigation group, and component node must have a unique `id` matching `^[a-zA-Z][a-zA-Z0-9._-]{0,127}$`. Labels and array indices are never used as persistent keys.
- **Built-in component types**: `screen`, `vstack`, `hstack`, `section`, `card`, `collapsible-panel`, `tabs`, `heading`, `text`, `divider`, `status-indicator`, `button`, `text-input`, `multiline-input`, `numeric-input`, `toggle`, `select`, `slider`.
- **Custom component types**: Must match `^[a-z0-9-]+(\.[a-z0-9-]+)*:[a-zA-Z0-9_-]+$` (e.g., `music:waveform-preview`).

### B. Theme Definition (`postcog.theme.json`)
- **Required fields**: `schemaVersion`, `id`, `name`, `version`, `appearances`.
- Supports `light` and `dark` appearances, optional single-parent `extends` inheritance (with runtime cycle detection), semantic color tokens, typography scale/families, spacing, density (`compact | comfortable | spacious`), borders/radii, elevation, interactive states, motion, and component-level token references.

### C. User Customization (`postcog.user.json`)
- **Required fields**: `schemaVersion`, `profileId`.
- Separated strictly from shipped `postcog.ui.json` manifests.
- Scoped into `global`, `applications[appId]`, and `modules[moduleId]`.

### D. Host Integration Context (`PostCogHostContextData`)
- **Required fields**: `mode` (`standalone | hosted`), `profileId`, `appearance` (`light | dark`), `capabilities`, `policy`.
- Generic contract enabling hosts (such as LODNARB) to map their own internal manifests (such as `lodnarb.json`) into PTE without PTE knowing host-specific formats.

## 3. Unknown Fields & Extension Namespacing

- Fixed schema objects set `additionalProperties: false` so typos and unsupported fields fail validation predictably with explicit path diagnostics.
- Forward-compatible or application-specific metadata belongs inside `extensions`, where keys must match `^(x-[a-z0-9-]+|[a-z0-9-]+(\.[a-z0-9-]+)*:[a-zA-Z0-9_-]+)$`.

## 4. Compatibility & Migration Policy

- `schemaVersion` follows strict `MAJOR.MINOR.PATCH` semver.
- **Major mismatch** (`!= 1`): Rejected with `UNSUPPORTED_SCHEMA_VERSION`.
- **Newer minor (`1.x` where `x > 0`)**: Accepted in forward-compatible mode with a non-fatal `SCHEMA_VERSION_MINOR_NEWER` warning.
- Future breaking `2.0.0` migrations should implement explicit pure adapter functions transforming `1.x` JSON into `2.0.0` before validation rather than mutating source files in place.
