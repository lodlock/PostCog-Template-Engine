// Stage 2 regression tests: item 2.8 (PTE-AUD-017, -031).
import { describe, expect, it } from 'vitest';
import { PteConfigurationStore } from '@postcog/core';
import { PostCogThemeDefinition, PTE_SCHEMA_VERSION } from '@postcog/schemas';

const theme = (id: string, accent: string, name = id): PostCogThemeDefinition => ({
  schemaVersion: PTE_SCHEMA_VERSION,
  id,
  name,
  version: '1.0.0',
  appearances: { light: { colors: { accent } } },
});

describe('2.8 trusted and imported theme catalogs', () => {
  it('rejects an import that reuses a built-in or trusted id and keeps the active theme', () => {
    const store = new PteConfigurationStore({ theme: theme('host.brand', '#017279') });
    for (const id of ['host.brand', 'postcog.default']) {
      const out = store.importThemeJson(theme(id, '#FF00FF', 'Imposter'), { activate: true });
      expect(out.accepted).toBe(false);
      expect(out.diagnostics.map((d) => d.code)).toContain('THEME_ID_RESERVED');
    }
    expect(store.getActiveTheme().id).toBe('host.brand');
    expect(store.getThemeOrigin('host.brand')).toBe('trusted');
    expect(store.getThemeOrigin('postcog.default')).toBe('builtin');
  });

  it('does not activate an import unless asked; supports preview, commit and cancel', () => {
    const store = new PteConfigurationStore({ theme: theme('host.brand', '#017279') });
    expect(store.importThemeJson(theme('user.one', '#111111')).accepted).toBe(true);
    expect(store.getActiveTheme().id).toBe('host.brand');
    expect(store.getThemeOrigin('user.one')).toBe('imported');

    expect(store.previewTheme('user.one')).toBe(true);
    expect(store.getEffectiveTheme().id).toBe('user.one');
    expect(store.getActiveTheme().id).toBe('host.brand');
    store.cancelPreview();
    expect(store.getEffectiveTheme().id).toBe('host.brand');

    store.previewTheme('user.one');
    expect(store.commitPreview()).toBe(true);
    expect(store.getActiveTheme().id).toBe('user.one');
    expect(store.previewTheme('missing')).toBe(false);
  });

  it('recovers to the built-in default when the active imported theme is removed', () => {
    const store = new PteConfigurationStore();
    store.importThemeJson(theme('user.one', '#111111'), { activate: true });
    expect(store.getActiveTheme().id).toBe('user.one');
    expect(store.removeImportedTheme('user.one')).toBe(true);
    expect(store.getActiveTheme().id).toBe('postcog.default');
    expect(store.removeImportedTheme('postcog.default')).toBe(false);
  });

  it('a later trusted registration replaces an imported theme with the same id', () => {
    const store = new PteConfigurationStore();
    store.importThemeJson(theme('shared.id', '#111111'));
    store.registerTrustedTheme(theme('shared.id', '#222222', 'Trusted'));
    expect(store.getThemeOrigin('shared.id')).toBe('trusted');
    expect(store.getThemeCatalogRecord()['shared.id'].name).toBe('Trusted');
  });

  it('bounds the imported catalog but allows replacing an existing imported id', () => {
    const store = new PteConfigurationStore({ maxImportedThemes: 2 });
    expect(store.importThemeJson(theme('i.1', '#111111')).accepted).toBe(true);
    expect(store.importThemeJson(theme('i.2', '#222222')).accepted).toBe(true);
    const full = store.importThemeJson(theme('i.3', '#333333'));
    expect(full.accepted).toBe(false);
    expect(full.diagnostics.map((d) => d.code)).toContain('THEME_CATALOG_FULL');
    expect(store.importThemeJson(theme('i.2', '#444444')).accepted).toBe(true);
  });
});

describe('2.8 defensive copies and validated setters', () => {
  it('returned themes and catalogs cannot mutate the store', () => {
    const store = new PteConfigurationStore({ theme: theme('host.brand', '#017279') });
    store.getActiveTheme().appearances.light!.colors!.accent = '#000000';
    store.getThemeCatalogRecord()['host.brand'].name = 'Mutated';
    expect(store.getActiveTheme().appearances.light!.colors!.accent).toBe('#017279');
    expect(store.getActiveTheme().name).toBe('host.brand');
  });

  it('inputs are copied: mutating the caller object after registration has no effect', () => {
    const input = theme('host.brand', '#017279');
    const store = new PteConfigurationStore({ theme: input });
    input.appearances.light!.colors!.accent = '#000000';
    expect(store.getActiveTheme().appearances.light!.colors!.accent).toBe('#017279');
  });

  it('trySetProfileCustomization reports diagnostics and rejects cross-profile or invalid data', () => {
    const store = new PteConfigurationStore();
    const ok = store.trySetProfileCustomization('p.a', { schemaVersion: PTE_SCHEMA_VERSION, profileId: 'p.a', global: { density: 'compact' } });
    expect(ok.accepted).toBe(true);
    const cross = store.trySetProfileCustomization('p.a', { schemaVersion: PTE_SCHEMA_VERSION, profileId: 'p.b', global: {} });
    expect(cross.accepted).toBe(false);
    expect(cross.diagnostics.map((d) => d.code)).toContain('PROFILE_SCOPE_MISMATCH');
    const bad = store.trySetProfileCustomization('p.a', { schemaVersion: PTE_SCHEMA_VERSION, profileId: 'p.a', global: { density: 'huge' } });
    expect(bad.accepted).toBe(false);
    expect(store.getProfileCustomization('p.a')!.global!.density).toBe('compact');
    expect(store.deleteProfileCustomization('p.a')).toBe(true);
    expect(store.getProfileCustomization('p.a')).toBeUndefined();
  });
});
