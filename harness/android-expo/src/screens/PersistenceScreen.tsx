// Screen 5: persistence with harness SQLite adapters (plan §4.1.5, §8; proposal §3C.7).
// Every operation logs a PTE_HARNESS line so Stage 3C can collect results from logcat.
import React from 'react';
import { ScrollView, Text } from 'react-native';
import { createPteRepository, type PteProfileHandle, type PteRepository } from '@postcog/persistence';
import { BUILTIN_DEFAULT_THEME_DEFINITION, resolveTheme, createStandaloneHostContext } from '@postcog/core';
import type { PostCogThemeDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { shippedThemes } from '../fixtures';
import { createAtomicAdapter, createSingleWriterAdapter, loadTransfer, saveTransfer, type HarnessAdapter } from '../storage/sqliteAdapters';
import { Button, ButtonRow, LogView, styles, useLog } from '../host/common';

const customization = (profileId: string, density: 'compact' | 'comfortable'): PostCogUserCustomization => ({
  schemaVersion: '1.1.0',
  profileId,
  global: { density },
});

const ALL_THEMES: PostCogThemeDefinition[] = [BUILTIN_DEFAULT_THEME_DEFINITION, ...shippedThemes];

export function PersistenceScreen() {
  const { lines, log } = useLog('persistence');
  const adapters = React.useMemo(() => ({ atomic: createAtomicAdapter(), single: createSingleWriterAdapter() }), []);
  const [kind, setKind] = React.useState<'atomic' | 'single'>('atomic');
  const adapter: HarnessAdapter = adapters[kind];
  const repo: PteRepository = React.useMemo(() => createPteRepository({ adapter, namespace: 'harness' }), [adapter]);
  const [profile, setProfile] = React.useState<PteProfileHandle>(() => repo.activateProfile('harness.a'));
  const lastExport = React.useRef<string | undefined>(undefined);
  React.useEffect(() => setProfile(repo.activateProfile('harness.a')), [repo]);

  const run = (label: string, fn: () => Promise<unknown>) => async () => {
    try {
      const result = await fn();
      log(`${label}: ${JSON.stringify(result)}`);
    } catch (error) {
      log(`${label}: threw ${(error as Error).message}`);
    }
  };

  const resolvedTheme = (theme: PostCogThemeDefinition) =>
    JSON.stringify(resolveTheme({ hostContext: createStandaloneHostContext({ profileId: 'harness.a' }), applicationTheme: theme }).theme);

  return (
    <ScrollView>
      <Text style={styles.note}>
        Adapter {adapter.databaseName}: writeProtection {repo.writeProtection}; profile {profile.profileId}
      </Text>
      <ButtonRow>
        <Button label="Atomic adapter" selected={kind === 'atomic'} onPress={() => setKind('atomic')} />
        <Button label="Single-writer" selected={kind === 'single'} onPress={() => setKind('single')} />
        <Button label="Profile A" onPress={() => setProfile(repo.activateProfile('harness.a'))} />
        <Button label="Profile B" onPress={() => setProfile(repo.activateProfile('harness.b'))} />
      </ButtonRow>
      <ButtonRow>
        <Button label="Load" onPress={run('load', async () => { const r = await profile.loadCustomization(); return { status: r.status, revision: r.revision, density: r.value?.global?.density }; })} />
        <Button label="Save compact" onPress={run('save-compact', async () => { const cur = await profile.loadCustomization(); return profile.saveCustomization(customization(profile.profileId, 'compact'), { expectedRevision: cur.revision ?? null }); })} />
        <Button label="Save comfortable" onPress={run('save-comfortable', async () => { const cur = await profile.loadCustomization(); return profile.saveCustomization(customization(profile.profileId, 'comfortable'), { expectedRevision: cur.revision ?? null }); })} />
        <Button label="Save all themes" onPress={run('save-themes', async () => Promise.all(ALL_THEMES.map((t) => profile.saveTheme(t))).then((r) => r.map((x) => x.ok)))} />
      </ButtonRow>
      <ButtonRow>
        <Button
          label="Concurrent writers"
          onPress={run('concurrent', async () => {
            // Two repository instances (as two processes or windows would have) plus a timer-driven
            // background writer, all on the same profile and revision.
            const other = createPteRepository({ adapter, namespace: 'harness' }).activateProfile(profile.profileId);
            const start = await profile.loadCustomization();
            const expectedRevision = start.revision ?? null;
            const background = new Promise((resolve) =>
              setTimeout(() => resolve(other.saveCustomization(customization(profile.profileId, 'compact'), { expectedRevision })), 0)
            );
            const results = await Promise.all([
              profile.saveCustomization(customization(profile.profileId, 'comfortable'), { expectedRevision }),
              other.saveCustomization(customization(profile.profileId, 'compact'), { expectedRevision }),
              background,
            ]);
            return { writeProtection: repo.writeProtection, results };
          })}
        />
        <Button
          label="Switch during write"
          onPress={run('stale-profile', async () => {
            const pending = profile.saveCustomization(customization(profile.profileId, 'compact'));
            const next = repo.activateProfile(profile.profileId === 'harness.a' ? 'harness.b' : 'harness.a');
            setProfile(next);
            return pending;
          })}
        />
        <Button
          label="Write burst"
          onPress={run('burst', async () => {
            // Kill the process during this burst (Stage 3C) and check the record afterwards.
            let ok = 0;
            for (let i = 0; i < 200; i += 1) {
              const r = await profile.saveCustomization(customization(profile.profileId, i % 2 ? 'compact' : 'comfortable'));
              if (r.ok) ok += 1;
            }
            return { ok };
          })}
        />
      </ButtonRow>
      <ButtonRow>
        <Button label="Corrupt record" onPress={run('corrupt', async () => { const key = (await adapter.keys(`harness/v1/${profile.profileId}/`))[0]; if (key) await adapter.set(key, '{not json'); return { key }; })} />
        <Button label="Quarantine" onPress={run('quarantine', async () => (await profile.listQuarantine()).map((q) => q.reason))} />
        <Button label="Export" onPress={run('export', async () => { const r = await profile.exportProfile(); lastExport.current = r.json; return { ok: r.ok, bytes: r.json?.length, problems: r.problems }; })} />
        <Button
          label="Import into other"
          onPress={run('import', async () => {
            if (!lastExport.current) return 'export first';
            const target = repo.activateProfile(profile.profileId === 'harness.a' ? 'harness.b' : 'harness.a');
            setProfile(target);
            const res = await target.importProfile(lastExport.current, { mode: 'replace' });
            const themes = await target.loadThemes();
            const identical = themes.themes.every((t) => {
              const original = ALL_THEMES.find((o) => o.id === t.themeId);
              return !original || (t.value !== undefined && resolvedTheme(original) === resolvedTheme(t.value));
            });
            return { ok: res.ok, problems: res.problems, themes: themes.themes.length, resolvedIdentical: identical };
          })}
        />
        <Button
          label="Save export to transfer file"
          onPress={run('transfer-save', async () => {
            const r = await profile.exportProfile();
            if (!r.ok || !r.json) return { ok: false, problems: r.problems };
            const saved = await saveTransfer('profile', r.json);
            // 3C copies the file only after this line reports closed: true and integrity "ok".
            return { ok: saved.integrity === 'ok', bytes: r.json.length, ...saved };
          })}
        />
        <Button
          label="Import from transfer file"
          onPress={run('transfer-import', async () => {
            const json = await loadTransfer('profile');
            if (!json) return 'no transfer file';
            const res = await profile.importProfile(json, { mode: 'replace' });
            const loaded = await profile.loadCustomization();
            return { ok: res.ok, problems: res.problems, status: loaded.status, density: loaded.value?.global?.density };
          })}
        />
        <Button label="Reset store" onPress={run('reset', async () => { await adapter.clearAll(); return 'cleared'; })} />
      </ButtonRow>
      <LogView lines={lines} testID="persistence-log" />
    </ScrollView>
  );
}
