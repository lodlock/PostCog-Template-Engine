# ADR 0007: Hidden-Field Semantics by Reason and Shared Inputs

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-002, -023

## Context

One rule for all hidden fields broke model-specific forms. Required fields hidden by a condition
still blocked submission, `preserve-skip-optional` submitted unvalidated values, and fields that
shared a `stateKey` produced results that depended on node order.

## Decision

1. Each hidden node has a category:
   - **irrelevant**: its `visibility` condition is false, or a capability is missing or
     unauthorized. The draft is kept, the value is excluded from submission, and the field is
     never required.
   - **user**: hidden by the user's customization. The value stays relevant: defaults apply, it
     is validated, and the validation error carries a recovery path (`revealNodeIds`).
   - **presentation**: hidden by presentation level or `displayWhen`, or inside a collapsed
     panel. Same rules as user-hidden. A collapsed section is never irrelevant.
2. `hiddenValuePolicy` decides what a relevant hidden value submits. Invalid optional values are
   dropped (`HIDDEN_VALUE_DROPPED`), never submitted unvalidated.
3. The root `inputs` map is authoritative for a shared state key. Without it, constraints merge
   to the strictest combination independent of node order, and conflicts are reported
   (`INPUT_DEFINITION_CONFLICT`).
4. Validation runs on the same tree snapshot that produces the submission, with type checks.
5. A parent containing protected descendants cannot be hidden by the user.

## Consequences

Forms behave predictably when a model or capability changes which fields apply. Users can always
reach a field that blocks submission.
