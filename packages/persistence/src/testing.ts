import { PteStorageAdapter } from './adapter';

export interface InMemoryStorageAdapter extends PteStorageAdapter {
  /** Direct access for tests: the raw stored strings. */
  readonly data: Map<string, string>;
}

/**
 * A non-persistent adapter for tests, previews and examples. It keeps everything in memory
 * and loses it when the process ends; it is not a production storage implementation.
 */
export function createInMemoryStorageAdapter(initial?: Record<string, string>): InMemoryStorageAdapter {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    async get(key) {
      return data.get(key);
    },
    async set(key, value) {
      data.set(key, value);
    },
    async remove(key) {
      data.delete(key);
    },
    async keys(prefix) {
      return [...data.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    async compareAndSet(key, expected, next) {
      if (data.get(key) !== expected) return false;
      data.set(key, next);
      return true;
    },
  };
}
