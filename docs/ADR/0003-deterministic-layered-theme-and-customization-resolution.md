# ADR 0003: Deterministic Layered Theme and Customization Resolution

- **Status**: Accepted
- **Date**: 2026-12-17

## Context

Standalone apps, host apps, hosted modules, and multi-profile users all influence appearance. Naive deep recursive object merging can accidentally overwrite tokens with `null`, mutate source objects, drop `false`/`0`, loop infinitely on `extends`, or allow hosted modules to override host chrome unexpectedly.

## Decision

Implement an explicit, field-by-field typed resolver (`resolveTheme()` in `packages/core/src/theme-resolver.ts`) enforcing the 5-layer precedence:
1. Built-in defaults
2. Application defaults
3. Active host theme (with visited-set `extends` cycle detection)
4. Module overrides (filtered through `hostContext.policy.moduleThemePolicy`)
5. Profile-matched user customization (`global` → `applications[appId]` → `modules[moduleId]`)

## Rejected Alternatives

- **Generic `lodash.merge` / recursive deep merge**: Cannot enforce host policy filtering per token category, cannot distinguish `null` from `false`/`0` safely, and lacks cycle/alias diagnostics.

## Consequences

- Source configuration objects are never mutated.
- Output is strictly deterministic across repeated runs.
- Invalid colors, broken `$colors.*` aliases, and host-blocked overrides emit structured diagnostics and fall back cleanly.
