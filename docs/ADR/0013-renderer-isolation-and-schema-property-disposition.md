# ADR 0013: Renderer Isolation and Disposition of Unused Schema Properties

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-005, -008, -009, -010, -012, -021, -022, -027, -028, -029, -035
- **Amends**: ADR 0005 (toolchain is now React 19.3 / React Native 0.88.1)

## Context

Every node re-rendered on every keystroke, several native interaction details were missing, and
ten schema properties were accepted with no runtime effect.

## Decision

1. **Isolation.** The resolver reuses unchanged nodes from the previous tree (structural
   sharing). The renderer keeps one stable callbacks object (current state through getters), a
   theme object that only changes when its content changes, and memoizes each node on identity.
   Components render from `node` and read `callbacks.state` only in handlers.
2. **Native details.** Numeric inputs keep draft text; sensitive fields are masked with
   autocorrect and autofill off; confirmation is an inline step or the host's dialog; one root
   `ScrollView` keeps taps while the keyboard is open, or the host owns scrolling; host insets;
   slider adjust actions; radios report `checked`; panels announce state once; error text is never
   shown; degraded nodes render as unavailable.
3. **Navigation ownership.** Hosts render outer navigation from the resolved tree. The shell is
   standalone-only; in-content tabs defer to `onSelectScreen` when supplied.
4. **Schema properties.** Every property listed in PTE-AUD-012 is either implemented
   (confirmation, groups, badges, root capabilities, optional capabilities, columns,
   `defaults.themeId`, navigation preferences), deprecated with a warning
   (`customization.optional`), or documented as opaque (`extensions`). None is silently accepted.

## Consequences

Measured on the music-studio template (Node, react-test-renderer, RN shim): component renders per
keystroke fell from 14 to 2 on React 19.3.0 and 18.3.1. Resolution takes about 0.05 ms per call
(up from about 0.013 ms) because the 1.1 resolver also localizes, merges inputs and computes
submissions. Android, Hermes and TalkBack behaviour is not verified until Stage 3.
