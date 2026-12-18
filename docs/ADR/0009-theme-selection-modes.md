# ADR 0009: Theme Selection Modes

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-004, -032, -033

## Context

A user-selected catalog theme layered over the host theme instead of replacing it, hosts could
not say whether users may choose complete themes, and there were no semantic tokens beyond the
fixed 24 colors.

## Decision

1. Users choose one of three modes: `inherit` (keep the inherited theme), `override` (default;
   token-level changes on top), `explicit` (a complete catalog theme replaces the application,
   host and module layers). The most specific scope that states a mode decides.
2. `explicit` requires `allowUserFullThemeSelection` (default true standalone, false hosted).
   Refused selections fall back to `override` with a diagnostic; `result.selection` reports the
   outcome.
3. Hosted modules inherit the host theme and never replace it; `defaults.themeId` applies only
   in standalone mode.
4. Themes gain namespaced `extensionColors`; module overrides need host policy.
5. Blocked module categories are reported; `shadowColor` aliases are resolved.

## Consequences

Theme precedence is deterministic in every mode, and the host keeps visual control of hosted
modules.
