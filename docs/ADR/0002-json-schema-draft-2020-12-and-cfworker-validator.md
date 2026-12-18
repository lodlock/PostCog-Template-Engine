# ADR 0002: JSON Schema Draft 2020-12 and `@cfworker/json-schema` Validator

- **Status**: Accepted
- **Date**: 2026-12-17

## Context

PTE validates untrusted declarative JSON (`postcog.ui.json`, `postcog.theme.json`, `postcog.user.json`, and host context) offline on mobile devices (including Hermes/React Native) and in Node tests.

## Decision

Standardize all schemas on **JSON Schema Draft 2020-12** and validate them using **`@cfworker/json-schema` (`4.1.9`, MIT)** with `shortCircuit: false`.

## Rejected Alternatives

- **`ajv` (`8.20.0`)**: Compiles schemas to JavaScript code via `new Function(...)` at runtime, which conflicts with strict CSP/mobile environments and PTE's zero-dynamic-code-generation security posture; also pulls `require-from-string`.
- **Hand-written validation only**: Lacks portable, standard `.schema.json` artifacts for external tooling, IDEs, and non-JS future renderers.

## Consequences

- Zero `eval` or `new Function` anywhere in validation.
- Standalone `.schema.json` files are emitted cleanly at build time to `packages/schemas/schemas/`.
- Validation latency measured under 1 ms median for `templates/music-studio.ui.json`.
