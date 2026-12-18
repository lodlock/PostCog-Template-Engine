# Application & Module Integration Guide

## 1. Integrating a Standalone Application (e.g., Standalone Audio Tool)

1. Bundle `@postcog/schemas`, `@postcog/core`, `@postcog/components-react-native`, and `@postcog/renderer-react-native`.
2. Ship your declarative `postcog.ui.json` (with `"kind": "application"` or `"kind": "hybrid"`) and default `postcog.theme.json`.
3. Create a standalone host context via `createStandaloneHostContext({ profileId, appearance, capabilities })`.
4. Register application actions with `createActionRegistry(...)` and dispatch through `dispatchDeclarativeAction(...)`.
5. Persist user customizations per profile in application-private storage via `PteConfigurationStore` (never modifying the shipped `postcog.ui.json`).

## 2. Integrating as a Host Orchestrator (e.g., LODNARB-style Shell)

1. Do **not** embed host-specific manifest parsers inside PTE. Map your host manifest (capabilities, permissions, active profile, active host theme, allowed action prefixes) into `PostCogHostContextData` using `createHostedContext(...)`.
2. Set `policy.renderModuleShell: false` so hosted modules omit redundant toolbars and render cleanly inside your outer host navigation chrome.
3. Configure `policy.moduleThemePolicy` to decide whether hosted modules inherit the host theme strictly (`allowModuleThemeOverrides: false`) or may customize accents (`allowAccentOverride: true`).
4. Enforce real authorization inside your host action handlers and capability grants (`supported` vs `authorized`). Never treat UI visibility or disabled state as a security boundary.

## 3. Building Dual-Mode Modules

1. Author a single `postcog.ui.json` with `"kind": "hybrid"`, defining `shell` and `navigation.tabs` for standalone use while organizing screen children cleanly for embedded use.
2. Mark required inputs and critical status displays as protected:
   ```json
   "customization": { "hideable": false, "protectedReason": "required-control" }
   ```
3. Choose an explicit `hiddenValuePolicy` for every bound field:
   - `preserve-and-validate`: Keeps state and validates (required fields always validate).
   - `preserve-skip-optional`: Preserves draft data (e.g., draft lyrics when Instrumental mode is toggled on) while skipping optional validation.
   - `use-default-when-hidden`: Submits `defaults.stateDefaults[key]` when hidden.
   - `omit-when-hidden`: Excludes the key from `resolvedTree.effectiveSubmissionState` when hidden.
4. Register specialized UI widgets with vendor-prefixed names (`myaudio:waveform-preview`) via `ComponentRegistry`.

## 4. Verifying Inside a Real React Native Android Project

This repository compiles against `react-native@0.76.9` TypeScript definitions and verifies rendering via `react-test-renderer` and `react-native-web`. To verify inside a full Android APK project:
1. Reference the built workspace packages (`@postcog/schemas`, `@postcog/core`, `@postcog/components-react-native`, `@postcog/renderer-react-native`) in your React Native app (`package.json` + Metro resolver).
2. Run `npx react-native run-android` or `./gradlew assembleDebug` inside that host Android project and verify TalkBack screen-reader announcements, keyboard/D-pad focus rings, and orientation changes on an Android emulator or device.
