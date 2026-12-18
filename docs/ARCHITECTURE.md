# PTE Architecture Overview

## 1. Dependency Direction

PostCog Template Engine is an embeddable library suite. Applications depend on PTE; PTE never depends on any host or module application.

```text
@postcog/schemas
    ▲
@postcog/core  (zero React, React Native, DOM, or filesystem dependencies)
    ▲                                   ▲
@postcog/components-react-native        @postcog/persistence  (no React; host-supplied storage)
    ▲                                   ▲
@postcog/renderer-react-native          │
    ▲                                   │
Consumer Applications / Host Shells / Dual-Mode Modules
```

Because `@postcog/schemas` and `@postcog/core` contain zero React or React Native imports, future native Android (Jetpack Compose), web, or desktop renderers can reuse the exact same schema contracts, safety guards, theme resolver, presentation resolver, and action dispatcher.

## 2. Package Boundaries

- **`packages/schemas` (`@postcog/schemas`)**:
  - Exports TypeScript contracts (`PostCogUiDefinition`, `PostCogThemeDefinition`, `PostCogUserCustomization`, `PostCogHostContextData`, `ResolvedTheme`) and JSON Schema Draft 2020-12 definitions.
  - Emits standalone `.schema.json` artifacts to `packages/schemas/schemas/`.
- **`packages/core` (`@postcog/core`)**:
  - `safety.ts`: Input byte-size, depth, prototype-pollution, executable-URI, remote-URI, and path-traversal guards.
  - `validator.ts`: Draft 2020-12 validation using `@cfworker/json-schema`, plus semantic checks (duplicate IDs, component counts, screen references, color formats).
  - `theme-resolver.ts`: Pure, deterministic 5-layer theme inheritance and token alias resolution.
  - `conditions.ts` & `presentation-resolver.ts`: Pure declarative visibility/enablement evaluation, mode filtering, protection of required/critical nodes, user hiding/collapsing/reordering, and hidden-field submission state computation.
  - `form-validator.ts`: Screen field validation respecting `required`, numeric/string bounds, and hidden-field policies.
  - `action-dispatcher.ts`: Host-policy-checked, capability-checked action dispatch and sensitive-field redaction.
  - `config-store.ts`: Transactional, profile-isolated `PteConfigurationStore` with export/import and safe recovery.
- **`packages/components-react-native` (`@postcog/components-react-native`)**:
  - Implements 17 semantic primitives (`screen`, `vstack`, `hstack`, `section`, `card`, `collapsible-panel`, `tabs`, `heading`, `text`, `divider`, `status-indicator`, `button`, `text-input`, `multiline-input`, `numeric-input`, `toggle`, `select`, `slider`).
  - Provides `ComponentRegistry`, `PteUnknownComponentFallback`, and `PteComponentErrorBoundary`.
- **`packages/renderer-react-native` (`@postcog/renderer-react-native`)**:
  - Provides `<PteRenderer />`, `<PteShellView />`, and memoized `<PteNodeView />` keyed by stable `node.id` so runtime theme/density updates never unmount controlled inputs.

## 3. Standalone vs. Hosted Rendering Flow

```text
postcog.ui.json ──┐
postcog.theme.json┼─▶ resolveTheme() ──────────▶ ResolvedTheme ──┐
postcog.user.json ┤                                              ├─▶ <PteRenderer />
hostContext ──────┴─▶ resolvePresentationTree() ─▶ ResolvedTree ─┘
                                                       │
                          ┌────────────────────────────┴─────────────────────────┐
                          ▼                                                      ▼
            mode === 'standalone'                                   mode === 'hosted'
      renders <PteShellView> + screen                           omits inner <PteShellView>
      (unless renderModuleShell: false)                         (host supplies outer chrome)
```

## 4. Controlled Extension Points

- **Schema Extensions**: Any `ComponentNodeSpec`, `ScreenNodeSpec`, `PostCogUiDefinition`, `PostCogThemeDefinition`, or `PostCogUserCustomization` may include an `extensions` object whose keys match `x-<key>` or `<namespace>:<key>`.
- **Custom Components**: Applications may register domain-specific controls (e.g., `music:waveform-preview`, audio timelines, chat transcripts, terminal panes) using `registry.register('vendor:component', Component)`. Built-in types cannot be overridden unintentionally. Unregistered types render `PteUnknownComponentFallback` rather than crashing.
- **Host Integration**: Host platforms supply `PostCogHostContextData` instead of PTE knowing about host-specific filenames (such as `lodnarb.json`).

## 5. Explicitly Deferred Features

The following remain outside this initial foundation by design:
- Production integration into external Android apps (LODNARB, YuE2 Android)
- Visual drag-and-drop template editor and theme marketplace
- Cloud sync, cross-APK IPC, and shared background Android services
- Native Jetpack Compose / production Web / Desktop renderers
- Automated package publishing

## 6. Stage 2 Additions (2026-12-18)

- `@postcog/persistence` depends on schemas and core only, never on React. Hosts supply the
  storage adapter (ADR 0012).
- Core gained `compatibility.ts` (tolerant newer-minor normalization, ADR 0006), `inputs.ts`
  (shared input definitions, ADR 0007), `localization.ts` (ADR 0010) and `safe-lookup.ts`
  (own-property access). `presentation-resolver.ts` now also produces localized text, the
  submission snapshot, navigation groups, availability and structurally shared nodes.
- The toolchain is React 19.3.0, React Native 0.88.1 and TypeScript 6.0.3, with React 18.3.1
  compatibility tests. Package descriptions in section 2 predate Stage 2; the ADRs 0006 to 0013
  describe current behaviour.
