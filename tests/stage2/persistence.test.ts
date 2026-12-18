// Stage 2 tests for @postcog/persistence (roadmap item 2.11): storage-agnostic, profile-scoped,
// host-supplied adapters. Uses the in-memory test adapter and generic profile ids only.
import { describe, expect, it } from 'vitest';
import { createPteRepository, PteStorageAdapter } from '@postcog/persistence';
import { createInMemoryStorageAdapter } from '@postcog/persistence/testing';
import fs from 'node:fs';
import path from 'node:path';
import { PostCogUserCustomization } from '@postcog/schemas';

const custom = (profileId: string, density: 'compact' | 'comfortable' = 'compact'): PostCogUserCustomization => ({
  schemaVersion: '1.1.0',
  profileId,
  global: { density },
});
const baseTheme = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../themes/postcog-ocean-studio.theme.json'), 'utf8'));
const theme = (id: string) => ({ ...baseTheme, id, name: `Theme ${id}` });

function setup(adapter: PteStorageAdapter = createInMemoryStorageAdapter()) {
  let tick = 0;
  const repo = createPteRepository({ adapter, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)) });
  return { repo, adapter };
}

describe('profile-scoped records with revisions', () => {
  it('saves, loads and increments revisions per profile', async () => {
    const { repo } = setup();
    const a = repo.activateProfile('profile.a');
    expect((await a.loadCustomization()).status).toBe('empty');
    expect(await a.saveCustomization(custom('profile.a'), { expectedRevision: null })).toMatchObject({ ok: true, revision: 1 });
    const loaded = await a.loadCustomization();
    expect(loaded).toMatchObject({ status: 'ok', revision: 1 });
    expect(loaded.value?.global?.density).toBe('compact');
    expect(await a.saveCustomization(custom('profile.a', 'comfortable'), { expectedRevision: 1 })).toMatchObject({ ok: true, revision: 2 });
  });

  it('refuses a customization addressed to another profile', async () => {
    const a = setup().repo.activateProfile('profile.a');
    const res = await a.saveCustomization(custom('profile.b'));
    expect(res.problems[0].code).toBe('PROFILE_MISMATCH');
  });

  it('detects revision conflicts, including concurrent writes', async () => {
    const { repo } = setup();
    const a = repo.activateProfile('profile.a');
    await a.saveCustomization(custom('profile.a'));
    const [first, second] = await Promise.all([
      a.saveCustomization(custom('profile.a', 'comfortable'), { expectedRevision: 1 }),
      a.saveCustomization(custom('profile.a', 'compact'), { expectedRevision: 1 }),
    ]);
    expect(first.ok).toBe(true);
    expect(second).toMatchObject({ ok: false, currentRevision: 2 });
    expect(second.problems[0].code).toBe('REVISION_CONFLICT');
    expect((await a.loadCustomization()).value?.global?.density).toBe('comfortable');
  });

  it('uses compareAndSet to catch a writer outside this repository', async () => {
    const adapter = createInMemoryStorageAdapter();
    const a = setup(adapter).repo.activateProfile('profile.a');
    await a.saveCustomization(custom('profile.a'));
    // Another process replaces the record between our read and write.
    const originalGet = adapter.get.bind(adapter);
    let interfered = false;
    adapter.get = async (key) => {
      const value = await originalGet(key);
      if (!interfered && key.endsWith('/customization')) {
        interfered = true;
        const other = setup(adapter).repo.activateProfile('profile.a');
        await other.saveCustomization(custom('profile.a', 'comfortable'));
      }
      return value;
    };
    const res = await a.saveCustomization(custom('profile.a'));
    expect(res.problems[0].code).toBe('REVISION_CONFLICT');
  });

  it('refuses oversized records', async () => {
    const adapter = createInMemoryStorageAdapter();
    const a = createPteRepository({ adapter, maxRecordBytes: 40 }).activateProfile('profile.a');
    expect((await a.saveCustomization(custom('profile.a'))).problems[0].code).toBe('RECORD_TOO_LARGE');
    expect(adapter.data.size).toBe(0);
  });
});

describe('stale profile guard', () => {
  it('refuses every call on a handle after the profile switches, including queued writes', async () => {
    const { repo, adapter } = setup();
    const a = repo.activateProfile('profile.a');
    const pending = a.saveCustomization(custom('profile.a'));
    const b = repo.activateProfile('profile.b');
    expect(a.isCurrent()).toBe(false);
    expect((await pending).problems[0].code).toBe('STALE_PROFILE');
    expect((await a.loadCustomization()).problems[0].code).toBe('STALE_PROFILE');
    expect((await a.deleteProfile()).problems[0].code).toBe('STALE_PROFILE');
    expect([...(adapter as ReturnType<typeof createInMemoryStorageAdapter>).data.keys()]).toEqual([]);
    expect((await b.saveCustomization(custom('profile.b'))).ok).toBe(true);
  });

  it('rejects malformed profile ids instead of writing outside the profile', () => {
    const { repo } = setup();
    expect(() => repo.activateProfile('../profile.b')).toThrow();
    expect(() => repo.activateProfile('')).toThrow();
  });
});

describe('validation on load, quarantine and recovery', () => {
  it('quarantines corrupt, invalid and misaddressed records and falls back to defaults', async () => {
    const adapter = createInMemoryStorageAdapter();
    const { repo } = setup(adapter);
    const a = repo.activateProfile('profile.a');
    const key = 'pte/v1/profile.a/customization';
    for (const raw of [
      '{not json',
      JSON.stringify({ format: 'pte.record', formatVersion: 1, kind: 'customization', profileId: 'profile.a', revision: 1, savedAt: '', payload: '{"schemaVersion":"1.1.0"}' }),
      JSON.stringify({ format: 'pte.record', formatVersion: 1, kind: 'customization', profileId: 'profile.b', revision: 1, savedAt: '', payload: JSON.stringify(custom('profile.b')) }),
    ]) {
      adapter.data.set(key, raw);
      const loaded = await a.loadCustomization();
      expect(loaded.status).toBe('recovered');
      expect(loaded.value).toBeUndefined();
      expect(adapter.data.has(key)).toBe(false);
    }
    const q = await a.listQuarantine();
    expect(q.map((r) => r.reason)).toEqual(['RECORD_QUARANTINED', 'VALIDATION_FAILED', 'PROFILE_MISMATCH']);
    // Problems never echo stored content.
    expect((await a.listQuarantine()).every((r) => !('raw' in r))).toBe(true);
    // After recovery the user can save again.
    expect((await a.saveCustomization(custom('profile.a'), { expectedRevision: null })).ok).toBe(true);
    expect((await a.clearQuarantine()).ok).toBe(true);
    expect(await a.listQuarantine()).toEqual([]);
  });

  it('leaves records from a newer engine untouched and refuses to overwrite them without force', async () => {
    const adapter = createInMemoryStorageAdapter();
    const a = setup(adapter).repo.activateProfile('profile.a');
    const key = 'pte/v1/profile.a/customization';
    const future = JSON.stringify({ format: 'pte.record', formatVersion: 2, anything: true });
    adapter.data.set(key, future);
    expect((await a.loadCustomization()).status).toBe('unsupported');
    expect((await a.saveCustomization(custom('profile.a'))).problems[0].code).toBe('RECORD_UNSUPPORTED');
    expect(adapter.data.get(key)).toBe(future);
    expect((await a.saveCustomization(custom('profile.a'), { force: true })).ok).toBe(true);

    // A document from an unsupported schema major is kept as well.
    adapter.data.set(key, JSON.stringify({ format: 'pte.record', formatVersion: 1, kind: 'customization', profileId: 'profile.a', revision: 3, savedAt: '', payload: JSON.stringify({ ...custom('profile.a'), schemaVersion: '2.0.0' }) }));
    expect((await a.loadCustomization()).status).toBe('unsupported');
    expect(adapter.data.has(key)).toBe(true);
  });

  it('preserves fields from a newer minor in the stored source for export', async () => {
    const a = setup().repo.activateProfile('profile.a');
    const newer = { ...custom('profile.a'), schemaVersion: '1.4.0', futureOption: { x: 1 } };
    expect((await a.saveCustomization(newer)).ok).toBe(true);
    const loaded = await a.loadCustomization();
    expect(loaded.source).toMatchObject({ futureOption: { x: 1 } });
    expect(loaded.value).not.toHaveProperty('futureOption');
  });
});

describe('themes, reset and delete', () => {
  it('stores imported themes per profile and deletes them', async () => {
    const { repo } = setup();
    const a = repo.activateProfile('profile.a');
    expect((await a.saveTheme(theme('user.ocean'))).ok).toBe(true);
    expect((await a.saveTheme(theme('user.forest'))).ok).toBe(true);
    const loaded = await a.loadThemes();
    expect(loaded.themes.map((t) => [t.themeId, t.status])).toEqual([
      ['user.forest', 'ok'],
      ['user.ocean', 'ok'],
    ]);
    expect((await a.deleteTheme('user.ocean')).ok).toBe(true);
    expect((await a.loadThemes()).themes.map((t) => t.themeId)).toEqual(['user.forest']);
    const b = repo.activateProfile('profile.b');
    expect((await b.loadThemes()).themes).toEqual([]);
  });

  it('resets customization and deletes a whole profile without touching others', async () => {
    const adapter = createInMemoryStorageAdapter();
    const { repo } = setup(adapter);
    const b = repo.activateProfile('profile.b');
    await b.saveCustomization(custom('profile.b'));
    const a = repo.activateProfile('profile.a');
    await a.saveCustomization(custom('profile.a'));
    await a.saveTheme(theme('user.ocean'));
    expect((await a.resetCustomization()).ok).toBe(true);
    expect((await a.loadCustomization()).status).toBe('empty');
    expect((await a.deleteProfile()).ok).toBe(true);
    expect([...adapter.data.keys()]).toEqual(['pte/v1/profile.b/customization']);
  });
});

describe('import and export', () => {
  it('round-trips a profile into another profile, re-addressing the customization', async () => {
    const { repo } = setup();
    const a = repo.activateProfile('profile.a');
    await a.saveCustomization(custom('profile.a'));
    await a.saveTheme(theme('user.ocean'));
    const exported = await a.exportProfile();
    expect(exported.ok).toBe(true);
    const b = repo.activateProfile('profile.b');
    const res = await b.importProfile(exported.json!);
    expect(res).toMatchObject({ ok: true, imported: { customization: true, themes: ['user.ocean'] } });
    expect((await b.loadCustomization()).value?.profileId).toBe('profile.b');
  });

  it('imports all or nothing and rejects unsupported bundles', async () => {
    const adapter = createInMemoryStorageAdapter();
    const a = setup(adapter).repo.activateProfile('profile.a');
    await a.saveTheme(theme('user.keep'));
    const before = new Map(adapter.data);
    const bad = JSON.stringify({ format: 'pte.profile-export', formatVersion: 1, profileId: 'x', themes: [theme('user.ok'), { id: 'broken' }] });
    const res = await a.importProfile(bad);
    expect(res.ok).toBe(false);
    expect(adapter.data).toEqual(before);
    for (const json of ['nope', JSON.stringify({ format: 'other' }), JSON.stringify({ format: 'pte.profile-export', formatVersion: 99, themes: [] })]) {
      expect((await a.importProfile(json)).problems[0].code).toBe('IMPORT_INVALID');
    }
    const dup = JSON.stringify({ format: 'pte.profile-export', formatVersion: 1, profileId: 'x', themes: [theme('user.a'), theme('user.a')] });
    expect((await a.importProfile(dup)).ok).toBe(false);
  });

  it('replace mode removes records not in the bundle; merge mode keeps them', async () => {
    const a = setup().repo.activateProfile('profile.a');
    await a.saveTheme(theme('user.old'));
    const bundle = JSON.stringify({ format: 'pte.profile-export', formatVersion: 1, profileId: 'x', themes: [theme('user.new')] });
    await a.importProfile(bundle, { mode: 'merge' });
    expect((await a.loadThemes()).themes.map((t) => t.themeId)).toEqual(['user.new', 'user.old']);
    await a.importProfile(bundle);
    expect((await a.loadThemes()).themes.map((t) => t.themeId)).toEqual(['user.new']);
  });
});

describe('adapter failures', () => {
  it('reports storage errors without throwing', async () => {
    const failing: PteStorageAdapter = {
      get: async () => {
        throw new Error('disk on fire');
      },
      set: async () => {
        throw new Error('disk on fire');
      },
      remove: async () => undefined,
      keys: async () => [],
    };
    const a = createPteRepository({ adapter: failing }).activateProfile('profile.a');
    expect((await a.loadCustomization()).problems[0].code).toBe('STORAGE_ERROR');
    const res = await a.saveCustomization(custom('profile.a'));
    expect(res.problems[0].code).toBe('STORAGE_ERROR');
    expect(JSON.stringify(res)).not.toContain('disk on fire');
  });
});

describe('single-writer and atomic compare-and-set adapters', () => {
  // A second writer (another repository instance: a second process, window or background task)
  // changes the record between this repository's revision read and its write.
  async function raceWithSecondWriter(adapter: PteStorageAdapter) {
    const a = setup(adapter).repo.activateProfile('profile.a');
    await a.saveCustomization(custom('profile.a'));
    const originalGet = adapter.get.bind(adapter);
    let interfered = false;
    adapter.get = async (key) => {
      const value = await originalGet(key);
      if (!interfered && key.endsWith('/customization')) {
        interfered = true;
        await setup({ ...adapter, get: originalGet }).repo.activateProfile('profile.a').saveCustomization(custom('profile.a', 'comfortable'));
      }
      return value;
    };
    return a.saveCustomization(custom('profile.a'), { expectedRevision: 1 });
  }

  it('reports the protection the adapter allows', () => {
    const atomic = createInMemoryStorageAdapter();
    const { compareAndSet: _omit, ...singleWriter } = atomic;
    expect(createPteRepository({ adapter: atomic }).writeProtection).toBe('atomic-compare-and-set');
    expect(createPteRepository({ adapter: singleWriter }).writeProtection).toBe('single-writer');
  });

  it('an atomic adapter rejects a concurrent writer with REVISION_CONFLICT', async () => {
    const res = await raceWithSecondWriter(createInMemoryStorageAdapter());
    expect(res.ok).toBe(false);
    expect(res.problems[0].code).toBe('REVISION_CONFLICT');
  });

  it('a single-writer adapter cannot detect a writer outside the repository (documented limit)', async () => {
    const { compareAndSet: _omit, ...singleWriter } = createInMemoryStorageAdapter();
    const res = await raceWithSecondWriter(singleWriter);
    // The other writer's change is overwritten: last write wins. Hosts that permit concurrent
    // writers must supply an adapter with an atomic compareAndSet.
    expect(res.ok).toBe(true);
  });
});
