// Stage 2 closeout (STAGE2-OBS-01): every shipped theme, the built-in default included, conforms
// to the theme schema and survives an export/import round trip unchanged.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_DEFAULT_THEME_DEFINITION,
  BUILTIN_TYPOGRAPHY,
  resolveTheme,
  validateThemeDefinition,
} from '@postcog/core';
import { createPteRepository } from '@postcog/persistence';
import { createInMemoryStorageAdapter } from '@postcog/persistence/testing';
import { PostCogThemeDefinition } from '@postcog/schemas';
import { standalone } from '../audit/helpers';

const themesDir = path.resolve(__dirname, '../../themes');
const shippedFiles = fs.readdirSync(themesDir).filter((f) => f.endsWith('.theme.json')).sort();

const shippedThemes: Array<[string, PostCogThemeDefinition]> = [
  ['builtin:postcog.default', BUILTIN_DEFAULT_THEME_DEFINITION],
  ...shippedFiles.map(
    (f) => [f, JSON.parse(fs.readFileSync(path.join(themesDir, f), 'utf8'))] as [string, PostCogThemeDefinition]
  ),
];

const errorsOf = (theme: unknown) =>
  validateThemeDefinition(theme).diagnostics.filter((d) => d.severity === 'error');

function setup() {
  let tick = 0;
  return createPteRepository({
    adapter: createInMemoryStorageAdapter(),
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
  });
}

describe('shipped themes conform to the theme schema', () => {
  it('ships the four theme files plus the built-in default', () => {
    expect(shippedFiles.length).toBeGreaterThanOrEqual(4);
  });

  it.each(shippedThemes)('%s validates without errors', (_name, theme) => {
    expect(errorsOf(theme)).toEqual([]);
    expect(validateThemeDefinition(theme).valid).toBe(true);
  });

  it.each(shippedThemes)('%s survives JSON serialization and revalidation unchanged', (_name, theme) => {
    const reparsed = JSON.parse(JSON.stringify(theme));
    const result = validateThemeDefinition(reparsed);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual(theme);
  });
});

describe('shipped themes round-trip through persistence export and import', () => {
  it.each(shippedThemes)('%s round-trips into another profile and resolves identically', async (_name, theme) => {
    const repo = setup();
    const a = repo.activateProfile('profile.a');
    expect((await a.saveTheme(theme)).ok).toBe(true);
    const exported = await a.exportProfile();
    expect(exported.ok).toBe(true);

    const b = repo.activateProfile('profile.b');
    const imported = await b.importProfile(exported.json!);
    expect(imported).toMatchObject({ ok: true, imported: { themes: [theme.id] } });
    const loaded = (await b.loadThemes()).themes.find((t) => t.themeId === theme.id);
    expect(loaded?.status).toBe('ok');
    expect(loaded?.value).toEqual(theme);

    for (const appearance of ['light', 'dark'] as const) {
      const hostContext = { ...standalone(), appearance };
      const before = resolveTheme({ hostContext, applicationTheme: theme });
      const after = resolveTheme({ hostContext, applicationTheme: loaded!.value! });
      expect(after.theme).toEqual(before.theme);
    }
  });
});

describe('typography weights (PTE 1.1 theme token)', () => {
  const withWeights = (weights: Record<string, unknown>): PostCogThemeDefinition =>
    ({
      ...BUILTIN_DEFAULT_THEME_DEFINITION,
      id: 'user.weights',
      appearances: { light: { typography: { weights } } },
    }) as unknown as PostCogThemeDefinition;

  it('keeps the built-in weights when a theme leaves them out', () => {
    const resolved = resolveTheme({ hostContext: standalone(), applicationTheme: shippedThemes[1][1] }).theme;
    expect(resolved.typography.weights).toEqual(BUILTIN_TYPOGRAPHY.weights);
  });

  it('lets a theme customize individual weights', () => {
    const theme = withWeights({ semibold: '500', bold: '800' });
    expect(validateThemeDefinition(theme).valid).toBe(true);
    const resolved = resolveTheme({ hostContext: standalone(), applicationTheme: theme }).theme;
    expect(resolved.typography.weights).toEqual({ regular: '400', medium: '500', semibold: '500', bold: '800' });
  });

  it('rejects weights outside the React Native numeric weight set and unknown weight roles', () => {
    for (const weights of [{ bold: '450' }, { bold: 700 }, { bold: 'heavy' }, { black: '900' }]) {
      expect(validateThemeDefinition(withWeights(weights)).valid).toBe(false);
    }
  });

  it('ignores invalid weights reaching the resolver without validation', () => {
    const resolved = resolveTheme({
      hostContext: standalone(),
      applicationTheme: withWeights({ bold: '450', medium: null }),
    });
    expect(resolved.theme.typography.weights.bold).toBe('700');
    expect(resolved.theme.typography.weights.medium).toBe('500');
  });
});
