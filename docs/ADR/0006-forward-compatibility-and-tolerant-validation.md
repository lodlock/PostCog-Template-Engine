# ADR 0006: Forward Compatibility and Tolerant Validation

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-001, -020, -025

## Context

Schema 1.0 documented that newer minor versions were accepted, but `additionalProperties: false`
rejected any new field or type. Hosts and modules ship on different schedules, so an older engine
must be able to open a newer-minor definition without guessing at semantics it does not know.

## Decision

1. Documents at or below the engine's minor are validated strictly. Newer minors of the same
   major are validated in tolerant mode; other majors are rejected.
2. Tolerant mode normalizes a copy against the engine's own schema:
   - unknown presentation properties are dropped (`UNKNOWN_FIELD_IGNORED`);
   - unknown properties in action bindings, field bindings, input definitions, visibility
     conditions, customization or customization policy, and unknown condition kinds, raise
     `UNSUPPORTED_SEMANTICS` and degrade the owning node: it renders as a visible unavailable
     placeholder and its action is refused; a degraded header action is removed; an unknown
     policy turns every customization flag off;
   - unknown component types become `pte:unsupported` with `originalType`.
3. `required: true` on a node makes its degradation block the screen's actions.
4. `requiredFeatures` and `requiredExtensions` let authors make the whole document fail when
   understanding is mandatory.
5. Validation returns `value` (normalized, for runtime) and `source` (sanitized original, for
   persistence and export).
6. Custom components get typed `customProps` checked against host-registered schemas.

## Rejected Alternatives

- **Accept unknown fields everywhere**: silently ignores security-relevant semantics, such as a
  new confirmation or permission flag.
- **Reject every newer minor**: forces lockstep releases between hosts and modules.

## Consequences

An older engine renders newer content safely and visibly degraded. Nothing it does not understand
can make an action more permissive. Exported documents keep fields the engine did not understand.
