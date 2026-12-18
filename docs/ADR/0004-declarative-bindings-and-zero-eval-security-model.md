# ADR 0004: Declarative Bindings and Zero-Eval Security Model

- **Status**: Accepted
- **Date**: 2026-12-17

## Context

Untrusted UI templates and themes must never execute code, fetch remote resources, pollute `Object.prototype`, or traverse local filesystems.

## Decision

1. Pre-parse untrusted inputs with `inspectUntrustedInput()` enforcing byte-size (`512 KiB`), depth (`24`), component-count (`500`), property-name (`__proto__`, `constructor`, `prototype`), executable-URI, remote-URI, and path-traversal checks.
2. Represent visibility and enablement as a closed declarative AST (`VisibilityConditionSpec`).
3. Represent actions as stable identifiers (`ActionBindingSpec.actionId`) dispatched strictly through an application-supplied `ActionRegistry` and gated by `hostContext.policy.allowedActionPrefixes` and capability grants (`supported && authorized`).

## Rejected Alternatives

- **Embedded JS expressions / sandboxed VM / `eval`**: Increases attack surface, mobile runtime weight, and audit complexity.

## Consequences

- PTE has zero executable-template surface.
- Authorization remains strictly inside the host application and its registered action handlers.
