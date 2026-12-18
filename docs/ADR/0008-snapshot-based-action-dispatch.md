# ADR 0008: Snapshot-Based Action Dispatch

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-006, -007 (core), -018, -019

## Context

Dispatch trusted the caller's binding and tree. It validated one state and submitted another, did
not check the source control, matched prefixes with `startsWith`, and ignored
`confirmationRequired`.

## Decision

`dispatchDeclarativeAction` re-resolves a fresh tree from current state and checks, in order:
the action id; host prefix policy on namespace segment boundaries; the caller's binding
capabilities; that a handler is registered; that the profile and definition match the caller's
tree (`STALE_DISPATCH`); root availability (`UI_UNAVAILABLE`); that the source control exists, is
visible, enabled, not degraded and declares the same action; declared capabilities; screen
validation on the same snapshot; an optional in-flight guard; confirmation (a `confirm` callback
or `confirmed: true`, otherwise it fails closed); and the active profile again. Handler errors are
caught and reported with a sanitized code only. The submission passed to the handler is the
validated snapshot.

## Consequences

The renderer cannot be used to fire an action that is not on screen, enabled and authorized.
Hosts still enforce business rules and permissions in their handlers.
