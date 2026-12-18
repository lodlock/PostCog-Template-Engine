import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createHostedContext,
  PteConfigurationStore,
  resolveTheme,
  validateThemeDefinition,
  validateUiDefinition,
  validateUserCustomization,
} from '@postcog/core';
import { PostCogThemeDefinition, PostCogUiDefinition, PTE_SCHEMA_VERSION } from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..');

function loadJson(relPath: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), 'utf8'));
}

describe('Security, Untrusted Imports, and Profile Isolation', () => {
  it('blocks prototype pollution, executable URIs, remote URLs, and path traversal', () => {
    const protoPayload = '{"schemaVersion":"1.0.0","id":"bad.proto","kind":"module","title":"Bad","version":"1.0.0","__proto__":{"polluted":true},"screens":[{"id":"s1","route":"/s1","title":"S1","children":[]}]}';
    const protoRes = validateUiDefinition(protoPayload);
    expect(protoRes.valid).toBe(false);
    expect(protoRes.diagnostics.some((d) => d.code === 'UNSAFE_PROPERTY_NAME')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const scriptRes = validateUiDefinition(loadJson('fixtures/invalid/remote-script-injection.ui.json'));
    expect(scriptRes.valid).toBe(false);
    expect(scriptRes.diagnostics.some((d) => d.code === 'EXECUTABLE_CONTENT_FORBIDDEN')).toBe(true);

    const remoteUrlTheme = validateThemeDefinition({
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'bad.remote',
      name: 'Remote Font',
      version: '1.0.0',
      appearances: {
        light: {
          typography: {
            fontFamilySans: 'https://evil.example/font.woff2',
          },
        },
      },
    });
    expect(remoteUrlTheme.valid).toBe(false);
    expect(remoteUrlTheme.diagnostics.some((d) => d.code === 'REMOTE_RESOURCE_FORBIDDEN')).toBe(true);

    const traversalUser = validateUserCustomization(loadJson('fixtures/invalid/path-traversal.user.json'));
    expect(traversalUser.valid).toBe(false);
    expect(traversalUser.diagnostics.some((d) => d.code === 'PATH_TRAVERSAL_FORBIDDEN')).toBe(true);
  });

  it('enforces size, depth, and component-count budgets', () => {
    const huge = 'x'.repeat(600_000);
    const sizeRes = validateUiDefinition(huge);
    expect(sizeRes.valid).toBe(false);
    expect(sizeRes.diagnostics.some((d) => d.code === 'INPUT_TOO_LARGE')).toBe(true);

    // Build deep nested structure > 24 levels
    let nested: Record<string, unknown> = { id: 'leaf', type: 'text', props: { text: 'end' } };
    for (let i = 0; i < 30; i += 1) {
      nested = { id: `n.${i}`, type: 'vstack', children: [nested] };
    }
    const depthRes = validateUiDefinition({
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'deep.ui',
      kind: 'module',
      title: 'Deep',
      version: '1.0.0',
      screens: [{ id: 's1', route: '/s1', title: 'S1', children: [nested] }],
    });
    expect(depthRes.valid).toBe(false);
    expect(depthRes.diagnostics.some((d) => d.code === 'MAX_DEPTH_EXCEEDED')).toBe(true);
  });

  it('preserves active valid theme and profile config when an invalid import fails', () => {
    const lightTheme = loadJson('themes/postcog-default-light.theme.json') as PostCogThemeDefinition;
    const ui = loadJson('templates/music-studio.ui.json') as PostCogUiDefinition;
    const store = new PteConfigurationStore({ ui, theme: lightTheme });

    const brokenThemeOutcome = store.importThemeJson(loadJson('fixtures/invalid/invalid-color-token.theme.json'));
    expect(brokenThemeOutcome.accepted).toBe(false);
    expect(brokenThemeOutcome.diagnostics.some((d) => d.code === 'INVALID_IMPORT_PRESERVED_ACTIVE')).toBe(true);
    expect(store.getActiveTheme().id).toBe('postcog.default.light');

    store.setProfileCustomization('profile.a', {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'profile.a',
      global: { density: 'compact' },
    });

    // Attempting to import profile.b customization into profile.a must fail and keep profile.a intact
    const crossProfile = store.importUserCustomizationJson('profile.a', {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'profile.b',
      global: { density: 'spacious' },
    });
    expect(crossProfile.accepted).toBe(false);
    expect(crossProfile.diagnostics.some((d) => d.code === 'PROFILE_SCOPE_MISMATCH')).toBe(true);
    expect(store.getProfileCustomization('profile.a')?.global?.density).toBe('compact');
  });

  it('isolates Profile A preferences from Profile B and never makes network requests', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const profileACustomization = loadJson('fixtures/valid/profile-a.user.json') as ReturnType<
      typeof validateUserCustomization
    >['value'];

    const profileBContext = createHostedContext({
      hostId: 'lodnarb',
      profileId: 'profile.work',
      appearance: 'light',
      policy: {},
    });

    const resolved = resolveTheme({
      hostContext: profileBContext,
      userCustomization: profileACustomization,
      moduleId: 'module.music-studio',
    });

    expect(resolved.diagnostics.some((d) => d.code === 'PROFILE_SCOPE_MISMATCH')).toBe(true);
    expect(resolved.theme.appearance).toBe('light');
    expect(resolved.theme.density).toBe('comfortable');
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });
});
