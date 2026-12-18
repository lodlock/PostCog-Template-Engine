// Harness-side storage adapters for @postcog/persistence (Stage 3A, proposal §3A.8).
// Persistence stays host-supplied: these live in the harness, not in PTE.
//
// - Single-writer: no compareAndSet. The repository reports writeProtection 'single-writer'.
// - Atomic: compareAndSet is one conditional SQL statement (INSERT … ON CONFLICT DO NOTHING for
//   an absent record, UPDATE … WHERE value = expected otherwise), which SQLite executes
//   atomically. It is not a read followed by a write.
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import type { PteStorageAdapter } from '@postcog/persistence';

export interface HarnessAdapter extends PteStorageAdapter {
  readonly databaseName: string;
  /** Test helper: removes every row of this database. */
  clearAll(): Promise<void>;
}

function openKv(databaseName: string): SQLiteDatabase {
  const db = openDatabaseSync(databaseName);
  db.execSync(
    'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);'
  );
  return db;
}

function baseAdapter(db: SQLiteDatabase, databaseName: string): HarnessAdapter {
  return {
    databaseName,
    async get(key) {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
      return row?.value ?? undefined;
    },
    async set(key, value) {
      await db.runAsync(
        'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [key, value]
      );
    },
    async remove(key) {
      await db.runAsync('DELETE FROM kv WHERE key = ?', [key]);
    },
    async keys(prefix) {
      // Case-sensitive prefix match (LIKE would be case-insensitive for ASCII).
      const rows = await db.getAllAsync<{ key: string }>(
        'SELECT key FROM kv WHERE substr(key, 1, length(?1)) = ?1 ORDER BY key',
        [prefix]
      );
      return rows.map((r) => r.key);
    },
    async clearAll() {
      await db.runAsync('DELETE FROM kv');
    },
  };
}

export function createSingleWriterAdapter(databaseName = 'pte-single-writer.db'): HarnessAdapter {
  return baseAdapter(openKv(databaseName), databaseName);
}

export function createAtomicAdapter(databaseName = 'pte-atomic.db'): HarnessAdapter {
  const db = openKv(databaseName);
  return {
    ...baseAdapter(db, databaseName),
    async compareAndSet(key, expected, next) {
      const result =
        expected === undefined
          ? await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING', [key, next])
          : await db.runAsync('UPDATE kv SET value = ? WHERE key = ? AND value = ?', [next, key, expected]);
      return result.changes === 1;
    },
  };
}

/**
 * A single-file transfer store for exported profile bundles (proposal §3C.7). It uses the
 * rollback journal (not WAL), so after a write the database is one self-contained file,
 * `files/SQLite/pte-transfer.db` in the app's data directory, which `run-as … cat` can copy
 * off the device before `pm clear` and back afterwards.
 */
export const TRANSFER_DATABASE = 'pte-transfer.db';

function openTransfer(): SQLiteDatabase {
  const db = openDatabaseSync(TRANSFER_DATABASE);
  db.execSync('PRAGMA journal_mode = DELETE; CREATE TABLE IF NOT EXISTS transfer (name TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);');
  return db;
}

export interface TransferSaveResult {
  /** `PRAGMA integrity_check` result before closing ("ok" when the file is sound). */
  integrity: string;
  /** Journal mode in effect for the write ("delete": no WAL or shared-memory side files). */
  journalMode: string;
  /** The connection was closed, so the file on disk is complete and no journal is pending. */
  closed: true;
}

/**
 * Writes the bundle and closes the connection before returning (Stage 3B review: the file must
 * be closed before 3C copies it off the device). With the rollback journal, a committed and
 * closed database leaves no `-journal`, `-wal` or `-shm` file behind.
 */
export async function saveTransfer(name: string, json: string): Promise<TransferSaveResult> {
  const db = openTransfer();
  try {
    await db.runAsync('INSERT INTO transfer (name, json) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET json = excluded.json', [name, json]);
    const integrity = (await db.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check ?? 'unknown';
    const journalMode = (await db.getFirstAsync<{ journal_mode: string }>('PRAGMA journal_mode'))?.journal_mode ?? 'unknown';
    return { integrity, journalMode, closed: true };
  } finally {
    await db.closeAsync();
  }
}

export async function loadTransfer(name: string): Promise<string | undefined> {
  const db = openTransfer();
  try {
    const row = await db.getFirstAsync<{ json: string }>('SELECT json FROM transfer WHERE name = ?', [name]);
    return row?.json ?? undefined;
  } finally {
    await db.closeAsync();
  }
}
