# PostCog Template Engine (PTE)

PostCog Template Engine (PTE) is an embeddable, offline-first presentation framework for building declarative, user-customizable, themeable interfaces in React Native and TypeScript.

An application or reusable module defines its screens, fields, layout containers, progressive disclosure rules, and action identifiers in declarative JSON (`postcog.ui.json`), styles them with semantic token themes (`postcog.theme.json`), and accepts profile-isolated user overrides (`postcog.user.json`) without modifying shipped application manifests.

PTE is completely independent of any specific host application:

```text
PostCog Template Engine (PTE)
    ├── Standalone applications (e.g., standalone audio tools)
    ├── Host orchestrator applications (e.g., multi-module Android shells)
    ├── Dual-mode modules (rendered standalone OR inside a host)
    └── Third-party React Native applications
```

## Key Capabilities

- **Standalone & Hosted Dual-Mode Rendering**: The exact same `postcog.ui.json` module renders with its own application shell in standalone mode or suppresses redundant chrome and inherits host context in hosted mode.
- **Zero Executable JSON**: No `eval`, no `Function`, no embedded scripts, and no arbitrary expression interpreters. Visibility and enablement use a finite AST (`VisibilityConditionSpec`); actions dispatch stable identifiers through a host-controlled registry.
- **Deterministic 5-Layer Theme Resolution**:
  1. PTE built-in defaults
  2. Application-provided defaults
  3. Active host theme (with `extends` inheritance and cycle detection)
  4. Permitted module-specific overrides (governed by host policy)
  5. Profile-scoped user customization (`global` → `applications` → `modules`)
- **Progressive Disclosure & Protection**: Supports `basic`, `standard`, and `advanced` modes, user-collapsible panels, optional field hiding, and hard protection for required controls, critical status indicators, accessibility functions, and security notices.
- **Untrusted Import Safety**: Enforces JSON Schema Draft 2020-12 validation, payload size/depth/component limits, prototype pollution guards, remote-URI rejection, path-traversal rejection, and transactional imports that never overwrite valid active configurations.
- **Offline & Privacy-First**: Zero telemetry, zero remote asset fetching, and strict profile isolation.

## Workspace Packages

| Package | Path | Responsibility |
| --- | --- | --- |
| `@postcog/schemas` | `packages/schemas` | Versioned JSON Schema Draft 2020-12 definitions and TypeScript contracts (`1.0.0`). |
| `@postcog/core` | `packages/core` | Platform-independent validation, safety checks, theme resolver, presentation resolver, form validator, action dispatcher, and `PteConfigurationStore`. Zero React/RN/DOM/Node-fs dependencies. |
| `@postcog/components-react-native` | `packages/components-react-native` | 17 accessible semantic React Native primitives, `ComponentRegistry`, unknown-component fallback, and error boundary. |
| `@postcog/renderer-react-native` | `packages/renderer-react-native` | `<PteRenderer />`, standalone `<PteShellView />`, and memoized `<PteNodeView />`. |
| `@postcog/example-standalone-demo` | `examples/standalone-demo` | Standalone Music Studio demo application and mock action controller. |
| `@postcog/example-hosted-module-demo` | `examples/hosted-module-demo` | Simulated host shell rendering the exact same Music Studio definition without duplicate toolbars. |
| `@postcog/example-dev-preview` | `examples/dev-preview` | Interactive Vite + `react-native-web` workbench exercising themes, profiles, modes, recovery, and action dispatch. |

## Quickstart

Install dependencies using a project-local npm cache:

```bash
npm install --cache ./.npm-cache --no-audit --no-fund
```

Build all packages and emit standalone `.schema.json` artifacts:

```bash
npm run build
```

Run the automated test suite (schema validation, theme resolution, progressive disclosure, security, React Native renderer, standalone/hosted integration, and performance benchmarks):

```bash
npm test
```

Launch the interactive browser preview workbench (`examples/dev-preview`):

```bash
npm run preview:dev
```

## Development Workflow

Development happens on `main`. Branches and worktrees need the owner's explicit approval; see
[AGENTS.md](AGENTS.md) for the rules, isolated commands and approval gates.

## Minimal Usage

### Standalone Application

```tsx
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';

<PteRenderer
  ui={myUiDefinition}
  hostContext={createStandaloneHostContext({ profileId: 'default', appearance: 'light' })}
  applicationTheme={myTheme}
  userCustomization={myUserPrefs}
  state={formState}
  onStateChange={(key, value) => setFormState((prev) => ({ ...prev, [key]: value }))}
  onDispatchAction={(binding, nodeId, tree) =>
    dispatchDeclarativeAction({ ui: myUiDefinition, hostContext, resolvedTree: tree, registry, binding, sourceNodeId: nodeId, screenId: tree.activeScreenId, state: formState })
  }
/>
```

### Hosted Module

```tsx
import { createHostedContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';

const hostContext = createHostedContext({
  hostId: 'my-host-shell',
  profileId: 'profile.personal',
  appearance: 'dark',
  capabilities: { 'audio.referenceInput': { supported: true, authorized: true } },
  policy: {
    renderModuleShell: false,
    moduleThemePolicy: { allowModuleThemeOverrides: false },
  },
});
```

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Schema Contracts & Versioning](docs/SCHEMAS.md)
- [Theme Inheritance & Resolution](docs/THEME_RESOLUTION.md)
- [Application & Module Integration Guide](docs/INTEGRATION_GUIDE.md)
- [Security & Privacy Model](docs/SECURITY_AND_PRIVACY.md)
- [Roadmap](docs/ROADMAP.md)
- [Architecture Decision Records](docs/ADR/0001-workspace-and-package-boundaries.md)
- [Working Rules for Agents and Contributors](AGENTS.md)
- [Agent Handoff](AGENT_HANDOFF.md)
