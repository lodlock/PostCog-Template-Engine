# Security & Privacy Model

## 1. Untrusted JSON Safeguards

Every externally imported UI, theme, user customization, or host context payload passes through `inspectUntrustedInput()` (`packages/core/src/safety.ts`) before schema validation:

- **Maximum payload size**: Default `524,288` bytes (`512 KiB`) checked prior to `JSON.parse`.
- **Maximum nesting depth**: Default `24` levels.
- **Maximum component count**: Default `500` nodes per UI definition (`DEFAULT_MAX_COMPONENTS`).
- **Prototype pollution defense**: Inspects `Object.getOwnPropertyNames()` at every object level, rejecting `"__proto__"`, `"constructor"`, and `"prototype"` (`UNSAFE_PROPERTY_NAME`) and cloning into fresh clean objects.
- **No executable content**: Rejects `javascript:`, `vbscript:`, `data:text/html`, `<script`, and inline DOM event handlers (`EXECUTABLE_CONTENT_FORBIDDEN`).
- **No remote resource fetching**: Rejects `http://`, `https://`, `ws://`, `wss://`, `ftp://`, and `file://` URIs anywhere in configurations (except JSON Schema `$schema` metadata at root `$.$schema`).
- **No filesystem path traversal**: Rejects `../`, `..\\`, Windows drive paths, UNC paths, and POSIX system directories in identifiers, routes, font families, and references (`PATH_TRAVERSAL_FORBIDDEN`).

## 2. Zero-Eval Runtime & Authorization Boundaries

- PTE never invokes `eval()`, `new Function()`, dynamic `require()`, or arbitrary expression interpreters.
- Declarative conditions use a closed AST (`equals`, `notEquals`, `in`, `truthy`, `falsy`, `capability`, `and`, `or`, `not`).
- Actions dispatch only through pre-registered TypeScript handlers in `ActionRegistry`, gated by `hostContext.policy.allowedActionPrefixes`, `requiredCapabilities` (`supported && authorized`), and optional pre-dispatch field validation.
- Hiding or disabling a control in JSON is a presentation hint only; host action handlers remain the authoritative authorization boundary.

## 3. Transactional Recovery & Profile Isolation

- `PteConfigurationStore` validates imports completely before mutating active state. Invalid imports return structured diagnostics (`INVALID_IMPORT_PRESERVED_ACTIVE`) and leave the active theme, UI, and profile preferences untouched.
- `resetProfileCustomization(profileId)` and `resetThemeToBuiltInDefaults()` always allow recovery from unwanted or broken state.
- Profile preferences are keyed by `profileId` and checked against `hostContext.profileId` during both `resolveTheme()` and `resolvePresentationTree()`, preventing cross-profile leakage (`PROFILE_SCOPE_MISMATCH`).
- `redactSensitiveState(ui, state)` replaces values for fields marked `sensitive: true` with `"[REDACTED]"` for safe diagnostic logging.
- PTE initiates zero network requests and collects zero telemetry or analytics.
