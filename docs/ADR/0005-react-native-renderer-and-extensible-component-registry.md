# ADR 0005: React Native Renderer and Extensible Component Registry

- **Status**: Accepted (amended by ADR 0013, 2026-12-18: toolchain React 19.3 / React Native 0.88.1; per-node isolation)
- **Date**: 2026-12-17

## Context

The flagship initial consumers use React Native, while future modules need domain-specific widgets (audio waveforms, chat views, terminals) without coupling PTE core to domain business logic. Furthermore, changing themes at runtime must not unmount controlled inputs or discard user drafts.

## Decision

1. Build `@postcog/components-react-native` using standard `react-native` primitives (`View`, `Text`, `TextInput`, `Pressable`, `ScrollView`, `Switch`, `useWindowDimensions`) typed against `react-native@0.76.9`.
2. Key `<PteNodeView />` by stable `node.spec.id` and wrap with `React.memo` and `PteComponentErrorBoundary`, rendering `PteUnknownComponentFallback` for unregistered component types.
3. Require custom components registered via `ComponentRegistry` to use vendor namespace syntax (`namespace:name`, e.g., `music:waveform-preview`), and suppress `<PteShellView />` when `hostContext.mode === 'hosted'` unless `renderModuleShell: true`.

## Rejected Alternatives

- **Keying components by array index or theme ID**: Causes controlled inputs to remount and lose focus/drafts during theme or reordering updates.
- **Unrestricted component name registration**: Risks accidental shadowing of built-in primitives.

## Consequences

- Runtime theme, appearance, and density switches update styles in place while preserving controlled input state.
- Unknown or failing custom widgets degrade gracefully to diagnosable fallback cards.
- Vitest uses a focused `react-native` test shim (`tests/helpers/react-native-test-shim.tsx`) while `tsc -b` checks against genuine `react-native@0.76.9` TypeScript declarations and `examples/dev-preview` bundles via `react-native-web@0.19.13`.
