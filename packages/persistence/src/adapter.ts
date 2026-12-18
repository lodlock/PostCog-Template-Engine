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
 * Optional `compareAndSet` gives true cross-process revision checks. Without it, revision
 * conflicts are detected for every writer that goes through the same repository instance
 * (writes are queued per key), but two processes writing the same key can still race.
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
