# ADR 0001: Workspace and Package Boundaries

- **Status**: Accepted
- **Date**: 2026-12-17

## Context

PostCog Template Engine (PTE) must serve React Native Android applications first while keeping its schema definitions and resolution logic reusable by future native Android, web, and desktop renderers without coupling to React Native or any host application (such as LODNARB or YuE2 Android).

## Decision

Organize PTE as an npm workspaces TypeScript monorepo with four core packages:
1. `@postcog/schemas` (`packages/schemas`) — JSON Schema Draft 2020-12 definitions and TypeScript types.
2. `@postcog/core` (`packages/core`) — Validation, safety inspection, theme resolution, presentation resolution, action dispatch, and configuration store with zero React, React Native, DOM, or filesystem dependencies.
3. `@postcog/components-react-native` (`packages/components-react-native`) — Semantic React Native primitives and extensible component registry.
4. `@postcog/renderer-react-native` (`packages/renderer-react-native`) — `<PteRenderer />` and `<PteShellView />`.

Use standard `npm` workspaces with TypeScript project references (`tsc -b`) instead of adding Turborepo, Nx, or pnpm.

## Rejected Alternatives

- **Single monolithic package**: Would leak React Native peer dependencies into core validation/resolution logic, making future non-RN renderers harder.
- **Heavy monorepo orchestrator (Nx/Turborepo) or pnpm**: Unnecessary dependency weight and broken Corepack pnpm bootstrap in the current environment.

## Consequences

- `@postcog/core` can run in Node, React Native Hermes/JSC, or browsers without polyfills.
- Build and typecheck stay fast (`tsc -b`) with minimal tooling overhead.
