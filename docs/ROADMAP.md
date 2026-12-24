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
- Component registration, schema validation and extension availability reporting become one contract.
  Today they can disagree.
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
- Confirmation moves onto it first, as the proof. Today it can be clipped to
  the module's area, has fixed colours and sizes, and gives no diagnostic when `onConfirmAction` rejects.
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

## Proposed: host template overrides (2026-12-23)

Status: proposed. Not designed in detail, approved or scheduled. Needs its own ADR and milestone.

### Why

PTE is the shared design foundation. A module such as YuE2 will supply its own PTE template. A host such as
LODNARB will render it, and override portions with host-specific template content where needed. Neither
has a PTE template yet.

Today a host can theme a module, restrict its actions, register its own renderer for a component type
(built-in types need `allowBuiltInOverride`), replace the wording of any text that has a localization key,
or replace the whole definition. These apply to a type, a key or everything. It cannot say "use the module's
template, but change this section".
A full replacement falls behind whenever the module updates its template.

### Proposal

A host-owned override document that targets one module definition and refers to its nodes by stable ID.

- H1. Operations: hide, relabel, reorder, replace and add nodes. Relabelling must have a defined order with
  the host's `translate` function, which already takes precedence over the definition's text.
- H2. Order: module definition, then host overrides, then user customization within host policy.
- H3. The document is validated like any other input, and the merged definition is validated again before
  it is resolved. If the merged result is invalid, the module's own definition is used and the failure is
  reported.
- H4. Overrides never weaken safety. They cannot remove required fields, validation, confirmations,
  capability requirements or sensitive-field handling. Core dispatch still authorizes every action.
  Validating the merged definition alone cannot show this; it must be compared with the module's original.
- H5. An override whose target is missing or incompatible is skipped with a diagnostic, never silently.
- H6. The document declares which module definition versions it supports. Module node IDs become a public,
  versioned contract.
- H7. The module's standalone presentation is unaffected.
- H8. PTE stays independent of any specific host or module.
- H9. Rendering, validation and dispatch use the same merged definition. Dispatch now recognizes a stale tree
  by profile and definition `id` only, so a tree must also identify the definition version and the overrides
  it was built from.

### Decide in the ADR

- Whether a module can mark nodes as not overridable, and how that relates to `protectedReason`.
- Whether added or replaced nodes may bind to host actions and host state, and how those are namespaced.
- What a node hidden by the host means for its value. [ADR 0007](ADR/0007-hidden-field-semantics-by-reason.md)
  covers irrelevant, user-hidden and presentation-hidden nodes, but not this case.
- What happens to saved user customization when an override replaces or removes its target.
- How a document states the definition versions it supports. A definition already has its own semantic
  `version`, separate from `schemaVersion`, but nothing compares it yet.
- Which node ID changes require a new major version of a module definition.

### Suggested order

1. One test-only hosted page in a real host application, using a sample module. This is work in the host's own
   repository.
2. The ADR, then the implementation, tested on that page.
3. The first real module template. Settle the override design first, because it decides how node IDs are chosen.

This item does not depend on the extension manifest, as long as overrides use only component types that the
host has registered.

The only renderer today is React Native. A module application that does not use React can supply a template
for a host to render, but showing it in its own standalone application needs another renderer.

How a native module's engine runs inside a host, as a library or as a separate app, is outside this item.
PTE does not provide communication between apps.
