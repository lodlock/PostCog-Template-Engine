// Independent audit: theme inheritance/customization (Phase E) and schema evolution (Phase H).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveTheme, validateUiDefinition } from '@postcog/core';
import {
  POSTCOG_HOST_CONTEXT_JSON_SCHEMA,
  POSTCOG_THEME_JSON_SCHEMA,
  POSTCOG_UI_JSON_SCHEMA,
  POSTCOG_USER_JSON_SCHEMA,
  PostCogThemeDefinition,
  SUPPORTED_SCHEMA_MAJOR,
  SUPPORTED_SCHEMA_MINOR,
} from '@postcog/schemas';
import { deepFreeze, hosted, standalone, uiWith } from './helpers';

const repoRoot = path.resolve(__dirname, '..', '..');

const hostTheme: PostCogThemeDefinition = {
  schemaVersion: '1.0.0', id: 'host.theme', name: 'Host', version: '1.0.0',
  appearances: {
    light: {
      colors: { accent: '#017279', surface: '#FFFFFF' },
      states: { focusRingWidth: 0 },
      motion: { reducedMotion: false },
    },
  },
};

describe('AUD-THM-01 elevation shadowColor aliases are resolved', () => {
  it('resolves "$colors.textPrimary" in elevation.shadowColor to a concrete color', () => {
    const theme: PostCogThemeDefinition = {
      schemaVersion: '1.0.0', id: 'alias.theme', name: 'Alias', version: '1.0.0',
      appearances: {
        light: {
          elevation: { low: { shadowColor: '$colors.textPrimary', shadowOpacity: 0.2, shadowRadius: 4, shadowOffsetY: 1, elevation: 2 } },
        },
      },
    };
    const { theme: resolved } = resolveTheme({ hostContext: standalone(), applicationTheme: theme });
    expect(resolved.elevation.low.shadowColor.startsWith('$')).toBe(false);
  });
});

describe('AUD-THM-02 blocked module override categories are reported', () => {
  it('emits a diagnostic when a hosted module tries to override density, states, motion or elevation', () => {
    const moduleTheme: PostCogThemeDefinition = {
      schemaVersion: '1.0.0', id: 'module.theme', name: 'Module', version: '1.0.0',
      appearances: { light: { density: 'compact', motion: { reducedMotion: true } } },
    };
    const { theme, diagnostics } = resolveTheme({
      hostContext: hosted('profile.a', { moduleThemePolicy: { allowModuleThemeOverrides: true, allowAccentOverride: true } }),
      hostTheme,
      moduleTheme,
    });
    expect(theme.density).toBe('comfortable');
    expect(diagnostics.some((d) => d.code === 'MODULE_OVERRIDE_BLOCKED_BY_HOST')).toBe(true);
  });
});

describe('AUD-THM-03 positive: precedence, immutability, determinism, false/zero', () => {
  it('is deterministic, never mutates frozen inputs, and keeps explicit 0 and false', () => {
    const inputs = deepFreeze({
      hostContext: hosted('profile.a', { moduleThemePolicy: { allowModuleThemeOverrides: true, allowAccentOverride: true } }),
      applicationTheme: { ...hostTheme, id: 'app.theme', appearances: { light: { colors: { accent: '#111111', danger: '#AA0000' } } } },
      hostTheme,
      moduleTheme: { ...hostTheme, id: 'module.theme', appearances: { light: { colors: { accent: '#222222', canvas: '#000000' } } } },
      userCustomization: { schemaVersion: '1.0.0', profileId: 'profile.a', global: { colorOverrides: { focus: '#123456' } } },
    });
    const a = resolveTheme(inputs as never);
    const b = resolveTheme(inputs as never);
    expect(a).toEqual(b);
    expect(a.theme.colors.accent).toBe('#222222'); // permitted module accent over host
    expect(a.theme.colors.canvas).not.toBe('#000000'); // blocked surface override
    expect(a.theme.colors.danger).toBe('#AA0000'); // app default where host is silent
    expect(a.theme.colors.focus).toBe('#123456'); // user wins
    expect(a.theme.states.focusRingWidth).toBe(0);
    expect(a.theme.motion.reducedMotion).toBe(false);
  });

  it('detects inheritance cycles and missing/cyclic aliases without throwing', () => {
    const t1: PostCogThemeDefinition = { ...hostTheme, id: 'c.1', extends: 'c.2', appearances: { light: { colors: { accent: '$colors.focus', focus: '$colors.accent', border: '$colors.nope' as string } } } };
    const t2: PostCogThemeDefinition = { ...hostTheme, id: 'c.2', extends: 'c.1' };
    const { diagnostics, theme } = resolveTheme({ hostContext: standalone(), applicationTheme: t1, themeCatalog: { 'c.2': t2 } });
    const codes = diagnostics.map((d) => d.code);
    expect(codes).toContain('THEME_INHERITANCE_CYCLE');
    expect(codes).toContain('TOKEN_ALIAS_CYCLE');
    expect(theme.colors.accent.startsWith('#')).toBe(true);
  });

  // SUPERSEDED (Stage 2, PTE-AUD-033 decision, ADR 0009): this characterization recorded that a
  // user-selected catalog theme was layered over the host theme. Original assertions:
  //   expect(theme.themeId).toBe('user.pick');
  //   expect(theme.colors.accent).toBe('#017279'); // host accent survives under the "selected" theme
  // Replacement expectation: selecting a complete theme is "explicit" mode. In hosted mode it
  // requires policy.allowUserFullThemeSelection; without it the host theme is kept and the
  // selection is reported. When permitted, the selected theme replaces the inherited layers.
  it('a user-selected complete theme is policy-gated in hosted mode and replaces when allowed (superseded characterization)', () => {
    const partialUserTheme: PostCogThemeDefinition = { ...hostTheme, id: 'user.pick', appearances: { light: { colors: { canvas: '#FAFAFA' } } } };
    const userCustomization = { schemaVersion: '1.0.0', profileId: 'profile.a', global: { activeThemeId: 'user.pick' } };
    const blocked = resolveTheme({ hostContext: hosted('profile.a'), hostTheme, themeCatalog: { 'user.pick': partialUserTheme }, userCustomization });
    expect(blocked.theme.themeId).toBe('host.theme');
    expect(blocked.diagnostics.map((d) => d.code)).toContain('CUSTOMIZATION_BLOCKED_BY_POLICY');
    const allowed = resolveTheme({
      hostContext: hosted('profile.a', { allowUserFullThemeSelection: true }), hostTheme,
      themeCatalog: { 'user.pick': partialUserTheme }, userCustomization,
    });
    expect(allowed.theme.themeId).toBe('user.pick');
    expect(allowed.theme.colors.canvas).toBe('#FAFAFA');
    expect(allowed.theme.colors.accent).not.toBe('#017279');
  });
});

// UPDATED (Stage 2): the audit ran against engine schema 1.0, so it used "1.1.0" as the newer minor.
// The engine is now 1.1, where 1.1.0 is a known version validated strictly. The same intent is kept
// by deriving the newer minor from the engine version (currently 1.2.0).
const NEWER_MINOR = `${SUPPORTED_SCHEMA_MAJOR}.${SUPPORTED_SCHEMA_MINOR + 1}.0`;

describe('AUD-SCH-01 forward compatibility of newer minor schema versions', () => {
  it('accepts a newer-minor template that adds an unknown optional property (documented as accepted with a warning)', () => {
    const ui = { ...uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }]), schemaVersion: NEWER_MINOR, i18nTable: 'strings.en' };
    const res = validateUiDefinition(ui);
    expect(res.diagnostics.map((d) => d.code)).toContain('SCHEMA_VERSION_MINOR_NEWER');
    expect(res.valid).toBe(true);
  });

  it('degrades a newer-minor template using a new built-in component type to the unknown-component fallback', () => {
    const ui = { ...uiWith([{ id: 'n.t', type: 'progress-bar' as string }]), schemaVersion: NEWER_MINOR };
    expect(validateUiDefinition(ui).valid).toBe(true);
  });
});

describe('AUD-SCH-02 semantic reference checks', () => {
  it('rejects tabs component items that reference unknown screens', () => {
    const ui = uiWith([{ id: 'n.tabs', type: 'tabs', props: { tabItems: [{ id: 't.1', label: 'Gone', screenId: 's.missing' }] } }]);
    expect(validateUiDefinition(ui).valid).toBe(false);
  });

  it('characterization: custom components cannot receive custom props outside `extensions`', () => {
    const ui = uiWith([{ id: 'n.w', type: 'music:waveform-preview', props: { samples: 128 } as never }]);
    expect(validateUiDefinition(ui).valid).toBe(false);
  });
});

describe('AUD-SCH-03 positive: emitted JSON Schema files match the TypeScript schema constants', () => {
  it('has no drift between packages/schemas/schemas/*.json and src constants', () => {
    const dir = path.join(repoRoot, 'packages/schemas/schemas');
    const pairs: Array<[string, unknown]> = [
      ['postcog.ui.schema.json', POSTCOG_UI_JSON_SCHEMA],
      ['postcog.theme.schema.json', POSTCOG_THEME_JSON_SCHEMA],
      ['postcog.user.schema.json', POSTCOG_USER_JSON_SCHEMA],
      ['postcog.host-context.schema.json', POSTCOG_HOST_CONTEXT_JSON_SCHEMA],
    ];
    for (const [file, constant] of pairs) {
      expect(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))).toEqual(JSON.parse(JSON.stringify(constant)));
    }
  });
});
