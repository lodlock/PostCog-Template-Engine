# PTE Roadmap

Direction set by the project owner on 2026-12-20 and extended on 2026-12-23 after an independent
architectural review. Nothing here is implemented or scheduled. Each item needs its own approved
milestone and ADR. Approved milestones are developed on `main` (see [AGENTS.md](../AGENTS.md)).

## Goal

PTE becomes an extensible, platform-independent design framework. Applications such as LODNARB and
standalone YuE2 Android use its components, themes and overlays, and keep ownership of application
logic, permissions, lifecycle and actions.

## Requirements

### Extensibility

- E1. Developer-defined component types and subtypes.
- E2. Namespaced extension registration.
- E3. Inheritance of base component contracts, theme tokens and customization capabilities.
- E4. Extension-specific property schemas and validation.
- E5. Platform-specific renderer implementations.
- E6. Discoverable styling properties for future visual editors.
- E7. Version compatibility, and graceful degradation when an extension is unavailable.
- E8. Programmatic component use, without the whole application using declarative PTE JSON.

### Themed overlays

- O1. Dialogs, confirmations, alerts, bottom sheets, full-screen modals, progress dialogs,
  selection dialogs, popovers and notifications, all themed.
- O2. The application owns what an overlay means: its logic, permissions, lifecycle and actions.

### Rules for all of it

- Existing schemas and component registrations keep working.
- Presentation, application behaviour and authorization stay separate.

## What exists today

| Mechanism | Where | Serves | Gap |
|---|---|---|---|
| Namespaced types (`music:waveform`), override guard, `clone()` | `packages/components-react-native/src/registry.ts` | E1, E2 | An entry is only a React component: no version, base type, prop schema or style description |
| `customProps` validated by a host-supplied JSON Schema per type | `validateCustomProps`, option `componentPropSchemas` in `packages/core/src/validator.ts` | E4 | Supplied separately from the registration, so the two can disagree. Without a schema, only a warning |
| Fallback card, `required` nodes blocking the screen, per-node error boundary | `packages/core/src/compatibility.ts`, `packages/components-react-native/src/fallbacks.tsx` | E7 | Core cannot tell that a well-formed custom type has no registered component. A missing extension shows the fallback but does not block the screen, even on a `required` node |
| Core and schemas without React | `packages/core`, `packages/schemas` | E5 | No written renderer contract or conformance suite |
| Theme tokens, `ComponentStyleOverride` | `packages/schemas/src/types.ts` | E3, E6 | The override list is closed (button, card, input, section, panel, tabs). An extension cannot declare its own |
| `extensions` objects with namespaced keys | `packages/schemas/src/ui.schema.ts` | E1, E7 | Free-form. Not on component nodes |
| `ConfirmationRequest` as plain data; `onConfirmAction` host override | `packages/core/src/action-dispatcher.ts`, `PteRenderer` | O1, O2 | Confirmation only |
| Fail-closed dispatch: policy, capabilities, validation, confirmation | `packages/core/src/action-dispatcher.ts` | O2 | None for current needs. Every overlay action should use it |

## Obstacles found during the S1 remediation

1. The confirmation panel is written into `PteRenderer` as an absolutely positioned view with a
   fixed scrim colour. There is no overlay layer above the module, no stacking, and no Back or focus
   contract.
2. PTE has no Back handling, by design. Overlays need a neutral "dismiss the top overlay" call
   that the host connects to Back. The harness's `BackContext` shows the host half.
3. Components take a `ResolvedNode` and a callbacks object, so using one without a definition (E8)
   needs an adapter or a separate props-only layer.
4. Error display differs by control: toggle and slider ignore `fieldErrors`. An extension contract has to
   say who shows errors.
5. On a degraded or unavailable screen, core refuses the actions but the buttons still look enabled.
6. `onResolved` is called for every new tree. A host that stores the tree and also builds
   `userCustomization` inline renders forever (found in the harness). The integration guide should
   warn about it.

## Recommendation

Build it in this order. Each step is useful alone and none breaks an existing definition.

1. **Extension manifest, as data, in core.** One object per type: name, version, base type, prop
   schema, supported customization, style properties. It feeds the existing
   `componentPropSchemas` and lets core report a missing extension before rendering. The current
   `register(type, component)` stays valid as a registration without a manifest.
2. **Props-only components.** Split each built-in into a themed component with plain props and a
   thin adapter from `ResolvedNode`. This gives E8, and it is the base extensions inherit from.
3. **Overlay host.** One overlay layer with a stack, themed scrim, focus handling and a
   `dismissTop()` the host connects to Back. An overlay request is plain data and its result is a
   value returned to the application, as `ConfirmationRequest` works today. Move the built-in
   confirmation onto it first, keeping `onConfirmAction`, then add dialog, alert, sheet and the rest.
4. **Open style overrides.** Let manifests declare namespaced component tokens. This needs a schema
   minor version. Do it once steps 1 to 3 show which tokens are needed.
5. **Second renderer.** Write the renderer contract and conformance tests from the React Native
   renderer, then prove them with one small non-React-Native renderer.

Overlays must not carry authority. A dialog's confirm button returns an answer; core dispatch still
decides whether the action runs.

Decide first: whether a missing extension on a `required` node should block the screen, as an
unknown built-in type does today. That changes behaviour for existing definitions, so it needs an ADR.

## Architecture requirements added on 2026-12-23

These refine E1 to E8, O1 and O2. Where they differ from the recommendation above, they take precedence.

### Extension contracts

- Keep three things distinct: a visual style variant, a functional subtype, and an entirely new
  component type.
- Extensions are described by namespaced, versioned manifests with platform-independent contracts.
- Component registration, schema validation and extension availability reporting become one contract
  (PTE-F9).
- Inheritance is bounded and cycle-checked, and never weakens the parent's safety contract.
- A required component that is unavailable prevents the affected screen's actions. It never just
  disappears. This settles the direction of the "Decide first" question above; the ADR is still needed,
  because behaviour changes for existing definitions.
- A missing subtype renderer does not fall back to its base type unless the manifest declares that safe.
- Extension versions and PTE schema versions are separate compatibility dimensions.
- Documentation must say that trusted third-party renderer code is not sandboxed. PTE validates only its
  declarative inputs.

### Programmatic use and theme

- Props-only primitives that work on their own, with a `PteThemeProvider` / `usePteTheme` API.
- Backward-compatible overlay tokens, including `scrim`, `info`, `infoSurface` and `overlaySurface`.

### Overlays

- A host-level overlay controller and presentation host, outside the scrolling module content.
- Confirmation moves onto it first, as the proof (PTE-F5, PTE-F6, PTE-F7).
- A presentation result is not an authorization. Core still authorizes the action.
- Required behaviour:
  - profile-scoped cancellation and rejection of stale results;
  - bounded stacking;
  - focus restoration, keyboard handling and accessibility;
  - dismissal by the host for recovery.
- Native `Modal` or a root-level `View` is decided by physical validation, not in advance.
- First set: confirmation, alert, selection, progress, form and sheet.
- Explicit later requirements: full-screen modals, anchored popovers, notifications and toast queues.

### Platforms

- Contracts stay platform-independent, for eventual web and Jetpack Compose renderers.

## Smaller open findings

PTE-F2 to PTE-F9 and the H-6 documentation gap are tracked in
[audit/REMEDIATION_STATUS.md](audit/REMEDIATION_STATUS.md). They are not scheduled.
