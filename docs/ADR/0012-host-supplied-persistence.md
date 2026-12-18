# ADR 0012: Host-Supplied, Storage-Agnostic Persistence

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-016, roadmap item 2.11

## Context

The configuration store was in memory with no persistence contract. Hosts use different storage
(AsyncStorage, MMKV, SQLite, files, servers), and PTE must not own identity or encryption.

## Decision

1. A separate package, `@postcog/persistence`, depends only on schemas and core. Core stays
   synchronous and storage-free.
2. The host supplies `PteStorageAdapter { get, set, remove, keys, compareAndSet? }`. Each record
   is one key, so the adapter's atomic `set` makes each write atomic.
3. Records are profile-scoped envelopes with a revision. Writes can state `expectedRevision`
   (`REVISION_CONFLICT`); writes are queued per key; `compareAndSet` gives cross-process
   protection when the adapter offers it.
4. `activateProfile` returns a handle; older handles fail with `STALE_PROFILE`, including writes
   already queued.
5. Records are validated on load. Invalid ones are quarantined and the caller falls back to
   defaults; records from a newer engine are left untouched and not overwritten without `force`.
6. Reset, profile delete, and all-or-nothing import and export (stored originals, re-addressed to
   the target profile) are provided. An in-memory adapter is exported from `./testing` only.

## Rejected Alternatives

- **Persistence inside core**: would force async I/O and a storage choice on every consumer.
- **A bundled AsyncStorage adapter**: ties PTE to one storage library and React Native.

## Consequences

Hosts keep control of storage, location, profiles and encryption. Without `compareAndSet`, two
processes writing the same key can still race; this is documented.

## Amendment (Stage 2 closeout)

There are two adapter kinds, and the repository reports which one it has in `writeProtection`:

- **Single-writer**: no `compareAndSet`. It is correct only when one repository instance is the
  sole writer of its namespace.
- **Atomic**: implements `compareAndSet`. It is required whenever the host permits concurrent
  writers, and `compareAndSet` must be atomic in the underlying storage.

Removals are not revision-checked in either kind. Tests cover both kinds, including the
documented last-write-wins limit of a single-writer adapter.
