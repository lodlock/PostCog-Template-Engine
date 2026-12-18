// Stage 2 regression tests: theme inheritance modes, extension colors and PTE-AUD-032 (ADR 0009).
import { describe, expect, it } from 'vitest';
import { createBuiltinResolvedTheme, resolveTheme } from '@postcog/core';
import { PostCogThemeDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { hosted, standalone } from '../audit/helpers';

const hostTheme: PostCogThemeDefinition = {
  schemaVersion: '1.1.0', id: 'host.theme', name: 'Host', version: '1.0.0',
  appearances: {
    light: {
      colors: { accent: '#017279', surface: '#FFFFFF' },
      extensionColors: { 'chat:userBubble': '$colors.accent', 'chat:scrim': '#00000080' },
    },
  },
};
const pick: PostCogThemeDefinition = {
  schemaVersion: '1.1.0', id: 'user.pick', name: 'Pick', version: '1.0.0',
  appearances: { light: { colors: { accent: '#AA00AA', canvas: '#FAFAFA' } } },
};
const builtin = createBuiltinResolvedTheme('light');

const user = (scopes: Partial<PostCogUserCustomization>): PostCogUserCustomization => ({
  schemaVersion: '1.1.0', profileId: 'profile.a', ...scopes,
});

describe('three theme modes', () => {
  it('inherit: keeps the host theme and ignores user token overrides and selection', () => {
    const r = resolveTheme({
      hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick },
      userCustomization: user({ global: { themeMode: 'inherit', activeThemeId: 'user.pick', colorOverrides: { accent: '#123456' }, density: 'compact' } }),
    });
    expect(r.selection.mode).toBe('inherit');
    expect(r.theme.themeId).toBe('host.theme');
    expect(r.theme.colors.accent).toBe('#017279');
    expect(r.theme.density).toBe('compact'); // non-token preferences still apply
    expect(r.diagnostics.filter((d) => d.code === 'THEME_SELECTION_IGNORED')).toHaveLength(2);
  });

  it('override (default): inherits and overrides selected tokens', () => {
    const r = resolveTheme({ hostContext: hosted(), hostTheme, userCustomization: user({ global: { colorOverrides: { accent: '#123456' } } }) });
    expect(r.selection.mode).toBe('override');
    expect(r.theme.themeId).toBe('host.theme');
    expect(r.theme.colors.accent).toBe('#123456');
    expect(r.theme.colors.surface).toBe('#FFFFFF');
  });

  it('explicit: a complete theme replaces the inherited layers where permitted', () => {
    const r = resolveTheme({
      hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick },
      userCustomization: user({ global: { activeThemeId: 'user.pick', colorOverrides: { focus: '#010203' } } }),
    });
    expect(r.selection).toMatchObject({ mode: 'explicit', explicitThemeId: 'user.pick', decidedBy: 'global' });
    expect(r.theme.colors.accent).toBe('#AA00AA');
    expect(r.theme.colors.surface).toBe(builtin.colors.surface); // host surface not inherited
    expect(r.theme.colors.focus).toBe('#010203'); // user tokens still apply on top
    expect(r.theme.extensionColors).toEqual({});
  });

  it('explicit is refused in hosted mode unless the host permits it', () => {
    const custom = user({ global: { themeMode: 'explicit', activeThemeId: 'user.pick' } });
    const blocked = resolveTheme({ hostContext: hosted(), hostTheme, themeCatalog: { 'user.pick': pick }, userCustomization: custom });
    expect(blocked.selection).toMatchObject({ mode: 'override', requestedMode: 'explicit' });
    expect(blocked.theme.themeId).toBe('host.theme');
    const ok = resolveTheme({
      hostContext: hosted('profile.a', { allowUserFullThemeSelection: true }), hostTheme,
      themeCatalog: { 'user.pick': pick }, userCustomization: custom,
    });
    expect(ok.theme.themeId).toBe('user.pick');
    const standaloneDenied = resolveTheme({
      hostContext: standalone('profile.a', { allowUserFullThemeSelection: false }), hostTheme,
      themeCatalog: { 'user.pick': pick }, userCustomization: custom,
    });
    expect(standaloneDenied.theme.themeId).toBe('host.theme');
  });

  it('explicit with a missing theme keeps the inherited theme and reports it', () => {
    const r = resolveTheme({ hostContext: standalone(), hostTheme, userCustomization: user({ global: { activeThemeId: 'nope' } }) });
    expect(r.theme.themeId).toBe('host.theme');
    expect(r.diagnostics.map((d) => d.code)).toContain('THEME_NOT_FOUND');
  });
});

describe('deterministic scope precedence', () => {
  it('the most specific scope decides the mode; token overrides layer global -> application -> module', () => {
    const custom = user({
      global: { activeThemeId: 'user.pick', colorOverrides: { accent: '#111111', focus: '#111111' } },
      applications: { 'app.x': { colorOverrides: { accent: '#222222' } } },
      modules: { 'mod.y': { themeMode: 'override', colorOverrides: { focus: '#333333' } } },
    });
    const r = resolveTheme({ hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick }, userCustomization: custom, appId: 'app.x', moduleId: 'mod.y' });
    expect(r.selection).toMatchObject({ mode: 'override', decidedBy: 'module' });
    expect(r.theme.themeId).toBe('host.theme');
    expect(r.theme.colors.accent).toBe('#222222');
    expect(r.theme.colors.focus).toBe('#333333');

    const appExplicit = resolveTheme({ hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick }, userCustomization: custom, appId: 'app.x' });
    expect(appExplicit.selection).toMatchObject({ mode: 'explicit', decidedBy: 'global' });
  });

  it('is independent of evaluation repeats and does not mutate inputs', () => {
    const custom = Object.freeze(user({ global: { activeThemeId: 'user.pick' } }));
    const a = resolveTheme({ hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick }, userCustomization: custom });
    const b = resolveTheme({ hostContext: standalone(), hostTheme, themeCatalog: { 'user.pick': pick }, userCustomization: custom });
    expect(a).toEqual(b);
  });
});

describe('extension semantic colors', () => {
  it('resolves host extension colors and their aliases', () => {
    const r = resolveTheme({ hostContext: standalone(), hostTheme });
    expect(r.theme.extensionColors).toEqual({ 'chat:userBubble': '#017279', 'chat:scrim': '#00000080' });
  });

  it('applies module extension colors only as permitted by host policy', () => {
    const moduleTheme: PostCogThemeDefinition = {
      schemaVersion: '1.1.0', id: 'mod.theme', name: 'Mod', version: '1.0.0',
      appearances: { light: { extensionColors: { 'chat:userBubble': '#FF0000', 'chat:scrim': '#000000' } } },
    };
    const policy = { moduleThemePolicy: { allowModuleThemeOverrides: true, allowedExtensionColors: ['chat:userBubble'] } };
    const r = resolveTheme({ hostContext: hosted('profile.a', policy), hostTheme, moduleTheme });
    expect(r.theme.extensionColors['chat:userBubble']).toBe('#FF0000');
    expect(r.theme.extensionColors['chat:scrim']).toBe('#00000080');
    expect(r.diagnostics.map((d) => d.code)).toContain('MODULE_OVERRIDE_BLOCKED_BY_HOST');
  });

  it('rejects invalid extension color values without echoing them', () => {
    const bad: PostCogThemeDefinition = {
      ...hostTheme, id: 'bad', appearances: { light: { extensionColors: { 'chat:userBubble': 'url(javascript:alert(1))' } } },
    };
    const r = resolveTheme({ hostContext: standalone(), applicationTheme: bad });
    expect(r.theme.extensionColors).toEqual({});
    expect(JSON.stringify(r.diagnostics)).not.toContain('javascript');
  });
});

describe('PTE-AUD-032', () => {
  it('resolves elevation shadowColor aliases and falls back on unknown aliases', () => {
    const t: PostCogThemeDefinition = {
      ...hostTheme, id: 'elev',
      appearances: { light: { elevation: {
        low: { shadowColor: '$colors.accent', shadowOpacity: 0.2, shadowRadius: 4, shadowOffsetY: 1, elevation: 2 },
        high: { shadowColor: '$colors.nope', shadowOpacity: 0.2, shadowRadius: 4, shadowOffsetY: 1, elevation: 2 },
      } } },
    };
    const r = resolveTheme({ hostContext: standalone(), applicationTheme: t });
    expect(r.theme.elevation.low.shadowColor).toBe(r.theme.colors.accent);
    expect(r.theme.elevation.high.shadowColor).toBe(builtin.elevation.high.shadowColor);
  });

  it('reports each module category a hosted module cannot override', () => {
    const moduleTheme: PostCogThemeDefinition = {
      schemaVersion: '1.1.0', id: 'm', name: 'M', version: '1.0.0',
      appearances: { light: { density: 'compact', states: { pressedOpacity: 0.5 }, motion: { reducedMotion: true }, elevation: {} } },
    };
    const r = resolveTheme({ hostContext: hosted('profile.a', { moduleThemePolicy: { allowModuleThemeOverrides: true } }), hostTheme, moduleTheme });
    const paths = r.diagnostics.filter((d) => d.code === 'MODULE_OVERRIDE_BLOCKED_BY_HOST').map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['$.moduleTheme.density', '$.moduleTheme.states', '$.moduleTheme.motion', '$.moduleTheme.elevation']));
  });
});
