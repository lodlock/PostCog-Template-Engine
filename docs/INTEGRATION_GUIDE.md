# Application & Module Integration Guide

## 1. Packages

| Package | Needs React | Purpose |
|---|---|---|
| `@postcog/schemas` | No | Types, JSON Schemas, version constants. |
| `@postcog/core` | No | Validation, theme and presentation resolution, localization, dispatch, configuration store. |
| `@postcog/persistence` | No | Profile-scoped records over a host-supplied storage adapter. |
| `@postcog/components-react-native` | Yes | Built-in components and the component registry. |
| `@postcog/renderer-react-native` | Yes | `<PteRenderer />`. |

Peer ranges: `react ^18.3.1 || ^19.0.0`, `react-native >=0.76.0`. Every package ships CommonJS
`dist` with declarations behind an `exports` map; `npm run test:packed` installs the tarballs into
a clean consumer and checks runtime and type consumption.

## 2. Standalone Application

1. Validate the shipped definition with `validateUiDefinition(json)`. Render `result.value`; keep
   `result.source` for export.
2. Create the context with `createStandaloneHostContext({ profileId, appearance, capabilities })`.
3. Register handlers with `createActionRegistry(...)`. In `onDispatchAction(binding, sourceNodeId,
   tree, meta)`, call `dispatchDeclarativeAction({ ..., confirmed: meta.confirmed })`.
4. Optionally set `defaults.themeId` to choose the application theme from the catalog.
5. Persist preferences with `@postcog/persistence` (section 6). Never rewrite the shipped
   definition.

## 3. Host Orchestrator (for example a LODNARB-style shell)

1. Map your manifest (capabilities, permissions, profile, theme, allowed action prefixes,
   language) into `createHostedContext(...)`. PTE knows nothing about host manifests, routing,
   providers or models.
2. **The host owns outer navigation.** Hosted modules render no shell or shell tabs. Read
   `tree.visibleTabs` (with `badge`), `tree.navigationGroups` and `tree.shell` from `onResolved`
   and draw them in your own navigation. A `tabs` component inside module content switches the
   module's own screens; pass `onSelectScreen` and `activeScreenId` to keep that under host
   control too.
3. Themes: modules inherit the host theme. `policy.moduleThemePolicy` decides what a module may
   override; `allowUserFullThemeSelection` decides whether users may pick a complete theme in
   hosted mode (default no). See `THEME_RESOLUTION.md`.
4. Localization: set `hostContext.language` / `fallbackLanguage`, or pass
   `localization={{ language, fallbackLanguage, translate }}` to the renderer. `translate(key,
   language)` returns text or `undefined`; PTE interpolates `{name}` parameters; PTE falls back to bundled `strings`, then the
   literal text, and reports `MISSING_TRANSLATION` once per key.
5. Runtime option lists (for example available models) go in `optionSources`, keyed by the
   field's `optionsSource`.
6. Keep authorization in your handlers. Hidden or disabled controls are presentation only.

## 4. Renderer Integration Notes

- **Scrolling and the keyboard.** By default the renderer owns one vertical `ScrollView` with
  `keyboardShouldPersistTaps="handled"`. If your screen already scrolls, pass `scrollMode="host"`.
  Keyboard avoidance (`KeyboardAvoidingView` or your library of choice) and the Android Back
  button are host responsibilities.
- **Short screens.** When the standalone shell is too short for its header and 96 dp of content (landscape with the
  keyboard open), the header shrinks and scrolls. Your own fixed rows above the renderer still take their height.
- **Safe areas.** Pass `contentInsets` from your safe-area provider; PTE does not depend on one.
- **Confirmation.** Without `onConfirmAction` the renderer shows an inline confirmation panel.
  Pass `onConfirmAction(request)` to use a native dialog; return `true` to proceed.
- **Errors.** `onComponentError(error, { nodeId, componentType })` receives render failures; the
  user only sees a generic message.
- **Recovery after validation errors.** Each `FieldValidationError` carries `recovery
  { screenId, nodeId, revealNodeIds, hiddenCategory }`. Pass `revealNodeIds` to the renderer to
  show and expand the field.
- **Performance.** Unchanged nodes keep their identity between resolutions, so a keystroke
  re-renders only the edited field and its ancestors. Custom components must render from their
  `node` (`boundValue`, `text`, `options`) and use `callbacks.state` only inside event handlers.
- **Slider drag (Stage 3A).** The track responds to touch through React Native's responder
  props.
  - A horizontal movement of 8 dp or more that is clearly horizontal captures the drag, and the
    grant blocks the native scroll view for the rest of it. A vertical movement is left to the
    scroll view.
  - While dragging, the quantized value is a local draft that is shown and announced but not
    committed. Release commits it once through `onStateChange`, and only if it changed.
  - A tap commits the tapped position.
  - Termination, or a change to disabled or read-only, discards the draft without committing.
  - On Android, losing window focus (notification shade, dialog, app switch) also discards it, and
    releasing the finger afterwards commits nothing.
  - An external value change during a drag does not interrupt it.
  - Right-to-left layouts mirror the track.
  - TalkBack adjust actions and the plus and minus buttons are unchanged.
  - Verified on a physical Android device (`docs/stage3/s1/S1_REPORT.md`). The window-focus rule was
    added afterwards and still needs its physical check.
- **Narrow displays.** `responsive.columns` defaults to one column below 600 dp; rows with
  `compactStackDirection: "vertical"` stack below 480 dp; long option lists render vertically.

## 5. Dual-Mode Modules

1. One definition with `shell` and `navigation` for standalone use; the same screens render
   hosted.
2. Protect required inputs and critical status from user hiding:
   `"customization": { "hideable": false, "protectedReason": "required-control" }`.
3. Hidden values (ADR 0007):
   - Not applicable (`visibility`, missing capability): the draft is kept, the value is excluded
     from submission, and the field is never required.
   - Hidden by the user or by presentation (`presentationLevel`, `displayWhen`, collapsed
     panels): the value stays relevant and is validated. `hiddenValuePolicy` decides what is
     submitted: `preserve-and-validate`, `preserve-skip-optional`, `use-default-when-hidden`,
     `omit-when-hidden`.
   - Fields that share a `stateKey` use the root `inputs` definition when present; otherwise the
     strictest combination, independent of node order (`INPUT_DEFINITION_CONFLICT`).
4. Register custom widgets with namespaced types (`myaudio:waveform-preview`) and, when they take
   properties, a prop schema through `componentPropSchemas`.

## 6. Persistence (`@postcog/persistence`, ADR 0012)

```ts
const repo = createPteRepository({ adapter: myAdapter, namespace: 'myapp' });
const profile = repo.activateProfile(currentProfileId);
const loaded = await profile.loadCustomization();          // ok | empty | recovered | unsupported
await profile.saveCustomization(next, { expectedRevision: loaded.revision });
```

The adapter has four methods (`get`, `set`, `remove`, `keys`) and an optional atomic
`compareAndSet`; map them to AsyncStorage, MMKV, SQLite, a file or a server. Handles go stale
when another profile is activated.

Choose the adapter kind by how many writers can touch the store. The repository reports the
kind in `repo.writeProtection`:

| Adapter kind | `writeProtection` | Use when | Guarantee |
|---|---|---|---|
| Single-writer (no `compareAndSet`) | `single-writer` | Exactly one repository instance in one process writes the namespace | Revision conflicts are detected only between callers of that one instance (writes are queued per key). Any other writer is overwritten silently. |
| Atomic (implements `compareAndSet`) | `atomic-compare-and-set` | Several processes, windows, background tasks or synced devices may write | Every customization and theme save is a compare-and-swap; a change by any other writer is reported as `REVISION_CONFLICT`. |

A host that allows concurrent writers must supply an atomic adapter. Its `compareAndSet` must be
atomic in the storage itself: a transaction, a conditional write, or an ETag or version check.
Implementing it as `get` followed by `set` gives no protection. In both kinds, removals (reset,
theme delete, profile delete, and the replace step of an import) are not revision-checked. `createInMemoryStorageAdapter` from
`@postcog/persistence/testing` is for tests and previews only.

## 7. Verifying Inside a React Native Android Project

This repository checks types against `react-native@0.88.1`, runs renderer tests on a React
Native shim under React 19.3.0 and 18.3.1, and builds a react-native-web preview. None of this is
Android evidence. Native validation (Hermes, TalkBack, keyboard, Back, rotation, narrow screens)
is Stage 3: see `docs/stage2/STAGE3_NATIVE_VALIDATION_PLAN.md`.
