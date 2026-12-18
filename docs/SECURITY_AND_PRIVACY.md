# Security & Privacy Model

## 1. Untrusted JSON Safeguards

Every imported UI definition, theme, user customization or host context passes through
`inspectUntrustedInput()` (`packages/core/src/safety.ts`) before schema validation. Defaults
(`DEFAULT_INPUT_SAFETY_LIMITS`, all overridable):

| Limit | Default |
|---|---|
| Payload size (string input, or all string content of an object) | 512 KiB |
| Nesting depth | 24 |
| Values visited (node budget, bounds shared-reference fan-out) | 100,000 |
| Single array length | 5,000 |
| Diagnostics returned | 100 |
| Components per UI definition | 500 |

- Cycles in programmatic objects are detected through the ancestor set; the first depth, budget
  or cycle violation stops the walk.
- `__proto__`, `constructor` and `prototype` are rejected as property names
  (`UNSAFE_PROPERTY_NAME`); input is cloned into fresh objects. All runtime lookups by id or state
  key use own-property access (`hasOwn`, `getOwn`), so inherited names never resolve.

## 2. Context-Aware String Policy (ADR 0011)

| Context | Examples | Policy |
|---|---|---|
| Every string | — | Script URIs are rejected: `javascript:`, `vbscript:`, `livescript:`, and `data:` with `text/html`, `application/xhtml+xml`, `image/svg+xml` or JavaScript types (`EXECUTABLE_CONTENT_FORBIDDEN`). |
| Text | labels, prose, defaults, extension data | Otherwise free: URLs and prose mentioning markup are allowed because PTE never loads or executes text. |
| Identifier | ids, routes, state keys, action ids, theme references | No network, `file:`, `content:` or `intent:` URIs (`REMOTE_RESOURCE_FORBIDDEN`) and no path traversal, drive or UNC paths (`PATH_TRAVERSAL_FORBIDDEN`). |
| Resource | `fontFamilySans`, `fontFamilyMono` | No URI scheme and no slash: a name the host resolves, never a location. |

Resource references (`ResourceRef {kind, id}`) are ids that the host maps to bundled resources.
PTE itself makes no network requests and loads no files.

## 3. Zero-Eval Runtime & Dispatch Boundaries (ADR 0008)

- No `eval`, `new Function`, dynamic `require` or expression interpreter. Conditions are a closed
  AST.
- `dispatchDeclarativeAction` re-resolves a fresh tree from the current state and checks, in
  order: action id; host prefix policy (`allowedActionPrefixes`, matched on namespace segment
  boundaries, so `music` does not allow `musicx.*`); the caller's binding capabilities; that a
  handler is registered; that the profile and definition still match the caller's tree
  (`STALE_DISPATCH`); root `requiredCapabilities` (`UI_UNAVAILABLE`); that the source control
  exists, is visible, enabled, not degraded and declares the same action; declared capabilities;
  screen validation; in-flight guard; confirmation (fails closed); the active profile again;
  then the handler, whose errors are caught and reported as `ACTION_HANDLER_FAILED` with only a
  sanitized code.
- Hiding or disabling a control is presentation. Host handlers remain the authority for business
  rules and permissions.

## 4. Sensitive Values

- Fields or shared inputs marked `sensitive` render with `secureTextEntry`, autocorrect,
  autocapitalize and autofill off, and never as multiline.
- `redactSensitiveState(ui, state)` replaces sensitive values with `"[REDACTED]"` for logging.
- Diagnostics, validation messages, persistence problems and dispatch errors never include
  field values. The component error boundary shows a generic message and passes the error only
  to the host's `onComponentError`.

## 5. Recovery & Profile Isolation

- `PteConfigurationStore` validates imports completely before changing anything
  (`INVALID_IMPORT_PRESERVED_ACTIVE`). Trusted and imported theme catalogs are separate. Getters
  return copies.
- Preferences are keyed by `profileId` and checked against `hostContext.profileId` in theme and
  presentation resolution (`PROFILE_SCOPE_MISMATCH`).
- `@postcog/persistence` (ADR 0012) validates every record on load, quarantines invalid ones,
  refuses calls from a handle whose profile is no longer active (`STALE_PROFILE`) and never
  overwrites records written by a newer engine without `force`. It stores no credentials and
  adds no encryption: storage, location and encryption at rest are the host's choice.
- PTE sends no network requests and collects no telemetry.
