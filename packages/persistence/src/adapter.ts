/**
 * The storage the host supplies. PTE never chooses a storage technology, location, identity
 * system or encryption scheme: a host maps these four calls onto AsyncStorage, MMKV, a file,
 * SQLite, secure storage or a server.
 *
 * Requirements on the host implementation:
 * - `set` replaces the whole value of one key atomically (readers see the old or the new value,
 *   never a mixture). Every PTE record is one key, so this makes each record write atomic.
 * - `keys(prefix)` returns every key starting with `prefix`.
 * - Values are opaque strings; the host may encrypt them at rest.
 *
 * Concurrency: choose one of two adapter kinds (`PteRepository.writeProtection` reports which).
 * - Single-writer adapter (no `compareAndSet`): revision conflicts are detected for every writer
 *   that goes through the same repository instance, because writes are queued per key. Two
 *   processes, two repository instances, or another program writing the same keys can still
 *   race, and the last write wins silently. Use it only where the host guarantees one writer.
 * - Atomic adapter (implements `compareAndSet`): customization and theme saves become a true
 *   compare-and-swap on the stored record, so a change by any other writer between load and save
 *   is reported as `REVISION_CONFLICT`. A host that permits concurrent writers (several
 *   processes, windows, background tasks or devices syncing the same store) must supply this.
 *   `compareAndSet` must be atomic in the underlying storage (a transaction, a conditional
 *   write, an ETag or version check); emulating it with `get` then `set` gives no protection.
 * Removals (reset, theme delete, profile delete, the replace step of an import) use `remove`
 * and are not revision-checked in either kind.
 */
export interface PteStorageAdapter {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  /**
   * Atomically writes `next` only if the current value equals `expected` (`undefined` meaning
   * absent). Returns false when the current value differs.
   */
  compareAndSet?(key: string, expected: string | undefined, next: string): Promise<boolean>;
}
