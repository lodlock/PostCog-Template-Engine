import { validateThemeDefinition, validateUserCustomization, ValidationResult } from '@postcog/core';
import { PostCogThemeDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { PteStorageAdapter } from './adapter';

/** Envelope format version. Records with a higher version are kept untouched, never rewritten. */
export const PTE_RECORD_FORMAT_VERSION = 1;
export const PTE_EXPORT_FORMAT = 'pte.profile-export';
export const PTE_EXPORT_FORMAT_VERSION = 1;
export const DEFAULT_MAX_RECORD_BYTES = 256 * 1024;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const THEME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type PteRecordKind = 'customization' | 'theme';

/** The stored envelope. `payload` is the sanitized original document as JSON text. */
export interface PteStoredRecord {
  format: 'pte.record';
  formatVersion: number;
  kind: PteRecordKind;
  profileId: string;
  revision: number;
  savedAt: string;
  payload: string;
}

export type PersistenceCode =
  | 'OK'
  | 'EMPTY'
  | 'INVALID_PROFILE_ID'
  | 'INVALID_THEME_ID'
  | 'STALE_PROFILE'
  | 'REVISION_CONFLICT'
  | 'RECORD_TOO_LARGE'
  | 'VALIDATION_FAILED'
  | 'PROFILE_MISMATCH'
  | 'RECORD_QUARANTINED'
  | 'RECORD_UNSUPPORTED'
  | 'IMPORT_INVALID'
  | 'STORAGE_ERROR';

export interface PersistenceProblem {
  code: PersistenceCode;
  /** Plain description. Never contains stored values. */
  message: string;
  /** Validation diagnostic codes, when a document failed validation. */
  diagnosticCodes?: string[];
}

export interface LoadResult<T> {
  /**
   * ok: a valid record. empty: nothing stored. recovered: the stored record was invalid; it was
   * quarantined and the caller should fall back to defaults. unsupported: written by a newer
   * engine; it is left untouched and must not be overwritten without `force`.
   */
  status: 'ok' | 'empty' | 'recovered' | 'unsupported';
  /** Normalized value for runtime use. */
  value?: T;
  /** The stored original (including fields this engine does not understand), for export. */
  source?: Record<string, unknown>;
  revision: number | null;
  problems: PersistenceProblem[];
}

export interface WriteResult {
  ok: boolean;
  /** New revision after a successful write. */
  revision?: number;
  /** Current revision when the write was refused with REVISION_CONFLICT. */
  currentRevision?: number | null;
  problems: PersistenceProblem[];
}

export interface WriteOptions {
  /**
   * The revision the caller last loaded (`null` for "nothing stored"). When given, the write is
   * refused with REVISION_CONFLICT if the stored revision differs. Omit to overwrite.
   */
  expectedRevision?: number | null;
  /** Overwrite a record written by a newer engine. */
  force?: boolean;
}

export interface QuarantinedRecord {
  key: string;
  kind: PteRecordKind | 'unknown';
  quarantinedAt: string;
  reason: PersistenceCode;
}

export interface ProfileExport {
  format: typeof PTE_EXPORT_FORMAT;
  formatVersion: number;
  profileId: string;
  exportedAt: string;
  customization?: Record<string, unknown>;
  themes: Record<string, unknown>[];
}

export interface ImportOptions {
  /** replace (default): the profile's records become exactly the imported ones. merge: add and overwrite. */
  mode?: 'replace' | 'merge';
}

export interface ImportResult {
  ok: boolean;
  imported: { customization: boolean; themes: string[] };
  problems: PersistenceProblem[];
}

export interface PteRepositoryOptions {
  adapter: PteStorageAdapter;
  /** Key prefix, so several apps can share one store. Default "pte". */
  namespace?: string;
  maxRecordBytes?: number;
  /** Clock, for tests. */
  now?: () => Date;
}

/**
 * Profile-scoped operations. A handle belongs to one profile and one activation: after the
 * repository switches to another profile, every call on an older handle is refused with
 * STALE_PROFILE, including a write that was already queued.
 */
export interface PteProfileHandle {
  readonly profileId: string;
  readonly epoch: number;
  isCurrent(): boolean;
  loadCustomization(): Promise<LoadResult<PostCogUserCustomization>>;
  saveCustomization(value: PostCogUserCustomization | Record<string, unknown>, options?: WriteOptions): Promise<WriteResult>;
  resetCustomization(): Promise<WriteResult>;
  loadThemes(): Promise<{ themes: Array<LoadResult<PostCogThemeDefinition> & { themeId: string }>; problems: PersistenceProblem[] }>;
  saveTheme(theme: PostCogThemeDefinition | Record<string, unknown>, options?: WriteOptions): Promise<WriteResult>;
  deleteTheme(themeId: string): Promise<WriteResult>;
  /** Removes every record of this profile, quarantined records included. */
  deleteProfile(): Promise<WriteResult>;
  exportProfile(): Promise<{ ok: boolean; json?: string; problems: PersistenceProblem[] }>;
  importProfile(json: string, options?: ImportOptions): Promise<ImportResult>;
  listQuarantine(): Promise<QuarantinedRecord[]>;
  clearQuarantine(): Promise<WriteResult>;
}

/**
 * The revision protection this repository can give (see the adapter documentation):
 * - `single-writer`: the adapter has no `compareAndSet`. Revision checks cover every writer that
 *   shares this repository instance (writes are queued per key). Correct only when this
 *   repository is the sole writer of its namespace: one process, one repository instance.
 * - `atomic-compare-and-set`: the adapter offers `compareAndSet`. Customization and theme saves
 *   are rejected with `REVISION_CONFLICT` when any other writer changed the record in between.
 */
export type PteWriteProtection = 'single-writer' | 'atomic-compare-and-set';

export interface PteRepository {
  /** Which revision protection the supplied adapter allows. */
  readonly writeProtection: PteWriteProtection;
  /** Makes `profileId` current and returns its handle. Older handles become stale. */
  activateProfile(profileId: string): PteProfileHandle;
  currentProfileId(): string | undefined;
}

function problem(code: PersistenceCode, message: string, diagnosticCodes?: string[]): PersistenceProblem {
  return diagnosticCodes && diagnosticCodes.length > 0 ? { code, message, diagnosticCodes } : { code, message };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function byteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function errorCodes(result: ValidationResult<unknown>): string[] {
  return [...new Set(result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code))];
}

function isUnsupportedVersion(result: ValidationResult<unknown>): boolean {
  return result.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION');
}

export function createPteRepository(options: PteRepositoryOptions): PteRepository {
  const adapter = options.adapter;
  const ns = (options.namespace ?? 'pte').replace(/\/+$/, '');
  const maxBytes = options.maxRecordBytes ?? DEFAULT_MAX_RECORD_BYTES;
  const now = options.now ?? (() => new Date());
  let epoch = 0;
  let current: string | undefined;
  const queues = new Map<string, Promise<unknown>>();
  let quarantineCounter = 0;

  const profilePrefix = (profileId: string) => `${ns}/v1/${encodeURIComponent(profileId)}/`;
  const customizationKey = (profileId: string) => `${profilePrefix(profileId)}customization`;
  const themePrefix = (profileId: string) => `${profilePrefix(profileId)}theme/`;
  const themeKey = (profileId: string, themeId: string) => `${themePrefix(profileId)}${encodeURIComponent(themeId)}`;
  const quarantinePrefix = (profileId: string) => `${profilePrefix(profileId)}quarantine/`;

  /** Serializes operations per key so read-check-write sequences do not interleave. */
  function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined
    );
    queues.set(key, settled);
    void settled.then(() => {
      if (queues.get(key) === settled) queues.delete(key);
    });
    return run;
  }

  function parseRecord(raw: string): { record?: PteStoredRecord; unsupported?: boolean } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
    if (!isObject(parsed) || parsed.format !== 'pte.record') return {};
    if (typeof parsed.formatVersion !== 'number') return {};
    if (parsed.formatVersion > PTE_RECORD_FORMAT_VERSION) return { unsupported: true };
    if (
      (parsed.kind !== 'customization' && parsed.kind !== 'theme') ||
      typeof parsed.profileId !== 'string' ||
      typeof parsed.revision !== 'number' ||
      !Number.isInteger(parsed.revision) ||
      parsed.revision < 1 ||
      typeof parsed.payload !== 'string'
    ) {
      return {};
    }
    return { record: parsed as unknown as PteStoredRecord };
  }

  async function quarantine(profileId: string, key: string, raw: string, kind: PteRecordKind, reason: PersistenceCode): Promise<void> {
    quarantineCounter += 1;
    const at = now().toISOString();
    const qKey = `${quarantinePrefix(profileId)}${at.replace(/[:.]/g, '-')}-${quarantineCounter}`;
    await adapter.set(qKey, JSON.stringify({ format: 'pte.quarantine', key, kind, reason, quarantinedAt: at, raw }));
    await adapter.remove(key);
  }

  async function readRevision(key: string): Promise<{ raw?: string; revision: number | null; unsupported: boolean }> {
    const raw = await adapter.get(key);
    if (raw === undefined) return { revision: null, unsupported: false };
    const parsed = parseRecord(raw);
    if (parsed.unsupported) return { raw, revision: null, unsupported: true };
    return { raw, revision: parsed.record?.revision ?? null, unsupported: false };
  }

  function activateProfile(profileId: string): PteProfileHandle {
    if (!PROFILE_ID_PATTERN.test(profileId)) {
      throw new Error('Invalid profile id: use 1-128 letters, digits, ".", "_", ":" or "-".');
    }
    epoch += 1;
    current = profileId;
    const myEpoch = epoch;
    const isCurrent = () => epoch === myEpoch && current === profileId;
    const stale = (): PersistenceProblem => problem('STALE_PROFILE', 'The active profile changed; this handle is no longer valid.');

    async function load<T>(
      key: string,
      kind: PteRecordKind,
      validate: (input: string) => ValidationResult<T>,
      check?: (value: T) => PersistenceProblem | undefined
    ): Promise<LoadResult<T>> {
      if (!isCurrent()) return { status: 'empty', revision: null, problems: [stale()] };
      return enqueue(key, async () => {
        let raw: string | undefined;
        try {
          raw = await adapter.get(key);
        } catch {
          return { status: 'empty', revision: null, problems: [problem('STORAGE_ERROR', 'The storage adapter failed to read.')] };
        }
        if (!isCurrent()) return { status: 'empty', revision: null, problems: [stale()] };
        if (raw === undefined) return { status: 'empty', revision: null, problems: [] };
        const parsed = parseRecord(raw);
        if (parsed.unsupported) {
          return { status: 'unsupported', revision: null, problems: [problem('RECORD_UNSUPPORTED', 'The record was written by a newer engine and was left untouched.')] };
        }
        const record = parsed.record;
        let reason: PersistenceProblem | undefined;
        let validation: ValidationResult<T> | undefined;
        if (!record || record.kind !== kind) {
          reason = problem('RECORD_QUARANTINED', 'The stored record was unreadable and was quarantined.');
        } else if (record.profileId !== profileId) {
          reason = problem('PROFILE_MISMATCH', 'The stored record belongs to another profile and was quarantined.');
        } else {
          validation = validate(record.payload);
          if (!validation.valid && isUnsupportedVersion(validation as ValidationResult<unknown>)) {
            return {
              status: 'unsupported',
              revision: record.revision,
              problems: [problem('RECORD_UNSUPPORTED', 'The stored document uses an unsupported schema version and was left untouched.')],
            };
          }
          if (!validation.valid || !validation.value) {
            reason = problem('VALIDATION_FAILED', 'The stored document failed validation and was quarantined.', errorCodes(validation as ValidationResult<unknown>));
          } else {
            reason = check?.(validation.value);
          }
        }
        if (reason) {
          try {
            await quarantine(profileId, key, raw, kind, reason.code);
          } catch {
            return { status: 'recovered', revision: null, problems: [reason, problem('STORAGE_ERROR', 'Quarantining the invalid record failed.')] };
          }
          return { status: 'recovered', revision: null, problems: [reason] };
        }
        return { status: 'ok', value: validation!.value, source: validation!.source, revision: record!.revision, problems: [] };
      });
    }

    async function write(
      key: string,
      kind: PteRecordKind,
      payload: string,
      writeOptions: WriteOptions | undefined
    ): Promise<WriteResult> {
      if (byteLength(payload) > maxBytes) {
        return { ok: false, problems: [problem('RECORD_TOO_LARGE', `The record exceeds ${maxBytes} bytes.`)] };
      }
      if (!isCurrent()) return { ok: false, problems: [stale()] };
      return enqueue(key, async () => {
        if (!isCurrent()) return { ok: false, problems: [stale()] };
        try {
          const existing = await readRevision(key);
          if (existing.unsupported && !writeOptions?.force) {
            return { ok: false, problems: [problem('RECORD_UNSUPPORTED', 'A newer engine wrote this record; pass force to overwrite it.')] };
          }
          if (writeOptions && 'expectedRevision' in writeOptions && writeOptions.expectedRevision !== undefined && writeOptions.expectedRevision !== existing.revision) {
            return {
              ok: false,
              currentRevision: existing.revision,
              problems: [problem('REVISION_CONFLICT', 'The record changed since it was loaded.')],
            };
          }
          const revision = (existing.revision ?? 0) + 1;
          const record: PteStoredRecord = {
            format: 'pte.record',
            formatVersion: PTE_RECORD_FORMAT_VERSION,
            kind,
            profileId,
            revision,
            savedAt: now().toISOString(),
            payload,
          };
          const next = JSON.stringify(record);
          if (!isCurrent()) return { ok: false, problems: [stale()] };
          if (adapter.compareAndSet) {
            const swapped = await adapter.compareAndSet(key, existing.raw, next);
            if (!swapped) {
              const latest = await readRevision(key);
              return {
                ok: false,
                currentRevision: latest.revision,
                problems: [problem('REVISION_CONFLICT', 'Another writer changed the record.')],
              };
            }
          } else {
            await adapter.set(key, next);
          }
          return { ok: true, revision, problems: [] };
        } catch {
          return { ok: false, problems: [problem('STORAGE_ERROR', 'The storage adapter failed to write.')] };
        }
      });
    }

    async function removeKeys(keys: string[]): Promise<WriteResult> {
      if (!isCurrent()) return { ok: false, problems: [stale()] };
      try {
        for (const key of keys) {
          await enqueue(key, () => adapter.remove(key));
        }
        return { ok: true, problems: [] };
      } catch {
        return { ok: false, problems: [problem('STORAGE_ERROR', 'The storage adapter failed to remove a record.')] };
      }
    }

    function prepareCustomization(value: unknown): { payload?: string; problems: PersistenceProblem[] } {
      const result = validateUserCustomization(value);
      if (!result.valid || !result.source) {
        return { problems: [problem('VALIDATION_FAILED', 'The customization is invalid.', errorCodes(result as ValidationResult<unknown>))] };
      }
      if (result.value?.profileId !== profileId) {
        return { problems: [problem('PROFILE_MISMATCH', 'The customization belongs to another profile.')] };
      }
      return { payload: JSON.stringify(result.source), problems: [] };
    }

    function prepareTheme(value: unknown): { payload?: string; themeId?: string; problems: PersistenceProblem[] } {
      const result = validateThemeDefinition(value);
      if (!result.valid || !result.source || !result.value) {
        return { problems: [problem('VALIDATION_FAILED', 'The theme is invalid.', errorCodes(result as ValidationResult<unknown>))] };
      }
      if (!THEME_ID_PATTERN.test(result.value.id)) {
        return { problems: [problem('INVALID_THEME_ID', 'The theme id cannot be stored.')] };
      }
      return { payload: JSON.stringify(result.source), themeId: result.value.id, problems: [] };
    }

    const handle: PteProfileHandle = {
      profileId,
      epoch: myEpoch,
      isCurrent,

      loadCustomization: () =>
        load(customizationKey(profileId), 'customization', (text) => validateUserCustomization(text), (value) =>
          value.profileId === profileId ? undefined : problem('PROFILE_MISMATCH', 'The stored customization names another profile and was quarantined.')
        ),

      async saveCustomization(value, writeOptions) {
        const prepared = prepareCustomization(value);
        if (!prepared.payload) return { ok: false, problems: prepared.problems };
        return write(customizationKey(profileId), 'customization', prepared.payload, writeOptions);
      },

      resetCustomization: () => removeKeys([customizationKey(profileId)]),

      async loadThemes() {
        if (!isCurrent()) return { themes: [], problems: [stale()] };
        let keys: string[];
        try {
          keys = await adapter.keys(themePrefix(profileId));
        } catch {
          return { themes: [], problems: [problem('STORAGE_ERROR', 'The storage adapter failed to list records.')] };
        }
        const themes: Array<LoadResult<PostCogThemeDefinition> & { themeId: string }> = [];
        for (const key of keys) {
          const themeId = decodeURIComponent(key.slice(themePrefix(profileId).length));
          const loaded = await load(key, 'theme', (text) => validateThemeDefinition(text), (value) =>
            value.id === themeId ? undefined : problem('VALIDATION_FAILED', 'The stored theme id does not match its key and was quarantined.')
          );
          themes.push({ ...loaded, themeId });
        }
        return { themes, problems: [] };
      },

      async saveTheme(theme, writeOptions) {
        const prepared = prepareTheme(theme);
        if (!prepared.payload || !prepared.themeId) return { ok: false, problems: prepared.problems };
        return write(themeKey(profileId, prepared.themeId), 'theme', prepared.payload, writeOptions);
      },

      async deleteTheme(themeId) {
        if (!THEME_ID_PATTERN.test(themeId)) return { ok: false, problems: [problem('INVALID_THEME_ID', 'Invalid theme id.')] };
        return removeKeys([themeKey(profileId, themeId)]);
      },

      async deleteProfile() {
        if (!isCurrent()) return { ok: false, problems: [stale()] };
        try {
          return removeKeys(await adapter.keys(profilePrefix(profileId)));
        } catch {
          return { ok: false, problems: [problem('STORAGE_ERROR', 'The storage adapter failed to list records.')] };
        }
      },

      async exportProfile() {
        const custom = await handle.loadCustomization();
        const themes = await handle.loadThemes();
        const problems = [...custom.problems, ...themes.problems, ...themes.themes.flatMap((t) => t.problems)];
        if (problems.some((p) => p.code === 'STALE_PROFILE' || p.code === 'STORAGE_ERROR')) return { ok: false, problems };
        const bundle: ProfileExport = {
          format: PTE_EXPORT_FORMAT,
          formatVersion: PTE_EXPORT_FORMAT_VERSION,
          profileId,
          exportedAt: now().toISOString(),
          ...(custom.source ? { customization: custom.source } : {}),
          themes: themes.themes.filter((t) => t.status === 'ok' && t.source).map((t) => t.source!),
        };
        return { ok: true, json: JSON.stringify(bundle, null, 2), problems };
      },

      async importProfile(json, importOptions) {
        const empty = { customization: false, themes: [] as string[] };
        if (!isCurrent()) return { ok: false, imported: empty, problems: [stale()] };
        if (typeof json !== 'string' || byteLength(json) > maxBytes * 64) {
          return { ok: false, imported: empty, problems: [problem('IMPORT_INVALID', 'The import is not text or is too large.')] };
        }
        let bundle: unknown;
        try {
          bundle = JSON.parse(json);
        } catch {
          return { ok: false, imported: empty, problems: [problem('IMPORT_INVALID', 'The import is not valid JSON.')] };
        }
        if (
          !isObject(bundle) ||
          bundle.format !== PTE_EXPORT_FORMAT ||
          typeof bundle.formatVersion !== 'number' ||
          bundle.formatVersion > PTE_EXPORT_FORMAT_VERSION ||
          (bundle.themes !== undefined && !Array.isArray(bundle.themes))
        ) {
          return { ok: false, imported: empty, problems: [problem('IMPORT_INVALID', 'The import is not a supported PTE profile export.')] };
        }
        // Validate everything before writing anything (all or nothing).
        const problems: PersistenceProblem[] = [];
        let customizationPayload: string | undefined;
        if (bundle.customization !== undefined) {
          // Imported settings are re-addressed to this profile.
          const reassigned = isObject(bundle.customization) ? { ...bundle.customization, profileId } : bundle.customization;
          const prepared = prepareCustomization(reassigned);
          if (!prepared.payload) problems.push(...prepared.problems);
          customizationPayload = prepared.payload;
        }
        const themePayloads: Array<{ themeId: string; payload: string }> = [];
        const seen = new Set<string>();
        for (const theme of (bundle.themes as unknown[] | undefined) ?? []) {
          const prepared = prepareTheme(theme);
          if (!prepared.payload || !prepared.themeId) {
            problems.push(...prepared.problems);
            continue;
          }
          if (seen.has(prepared.themeId)) {
            problems.push(problem('IMPORT_INVALID', 'The import contains the same theme id twice.'));
            continue;
          }
          seen.add(prepared.themeId);
          themePayloads.push({ themeId: prepared.themeId, payload: prepared.payload });
        }
        if (problems.length > 0) return { ok: false, imported: empty, problems };

        if ((importOptions?.mode ?? 'replace') === 'replace') {
          const existingThemes = await adapter.keys(themePrefix(profileId)).catch(() => [] as string[]);
          const toRemove = existingThemes.filter((k) => !seen.has(decodeURIComponent(k.slice(themePrefix(profileId).length))));
          if (customizationPayload === undefined) toRemove.push(customizationKey(profileId));
          const removed = await removeKeys(toRemove);
          if (!removed.ok) return { ok: false, imported: empty, problems: removed.problems };
        }
        const imported = { customization: false, themes: [] as string[] };
        if (customizationPayload !== undefined) {
          const res = await write(customizationKey(profileId), 'customization', customizationPayload, { force: true });
          if (!res.ok) return { ok: false, imported, problems: res.problems };
          imported.customization = true;
        }
        for (const t of themePayloads) {
          const res = await write(themeKey(profileId, t.themeId), 'theme', t.payload, { force: true });
          if (!res.ok) return { ok: false, imported, problems: res.problems };
          imported.themes.push(t.themeId);
        }
        return { ok: true, imported, problems: [] };
      },

      async listQuarantine() {
        if (!isCurrent()) return [];
        const keys = await adapter.keys(quarantinePrefix(profileId));
        const out: QuarantinedRecord[] = [];
        for (const key of keys) {
          const raw = await adapter.get(key);
          let meta: Record<string, unknown> = {};
          try {
            const parsed: unknown = raw === undefined ? {} : JSON.parse(raw);
            if (isObject(parsed)) meta = parsed;
          } catch {
            // listed with unknown metadata
          }
          out.push({
            key,
            kind: meta.kind === 'customization' || meta.kind === 'theme' ? meta.kind : 'unknown',
            quarantinedAt: typeof meta.quarantinedAt === 'string' ? meta.quarantinedAt : '',
            reason: typeof meta.reason === 'string' ? (meta.reason as PersistenceCode) : 'RECORD_QUARANTINED',
          });
        }
        return out;
      },

      async clearQuarantine() {
        if (!isCurrent()) return { ok: false, problems: [stale()] };
        return removeKeys(await adapter.keys(quarantinePrefix(profileId)));
      },
    };
    return handle;
  }

  return {
    writeProtection: typeof adapter.compareAndSet === 'function' ? 'atomic-compare-and-set' : 'single-writer',
    activateProfile,
    currentProfileId: () => current,
  };
}
