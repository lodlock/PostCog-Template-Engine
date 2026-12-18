# ADR 0011: Context-Aware String Policy

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-015 (and the traversal limits of -013, -014, -026)

## Context

One pattern list applied to every string. It rejected harmless prose and URLs in labels, yet let
`content:`, `intent:` and `data:image/svg+xml` through in positions that name resources.

## Decision

Strings are classified by position:
- **every string**: script URIs (`javascript:`, `vbscript:`, `livescript:`, executable `data:`
  types) are rejected;
- **text** (labels, prose, data): otherwise free, because PTE never loads or executes text;
- **identifier** (ids, routes, keys, references): no network, file, content or intent URIs and
  no traversal, drive or UNC paths;
- **resource name** (font families): no scheme and no slash.

Resources are typed references resolved by the host. Traversal is bounded by depth, a node
budget, array length and cycle detection, and lookups use own properties only.

## Consequences

Fewer false positives in content, stricter checks where a string could name a resource.
