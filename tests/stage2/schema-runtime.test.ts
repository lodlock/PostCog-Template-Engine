// Stage 2 regression tests: schema properties that were accepted but had no runtime effect
// (PTE-AUD-012). Each property is now implemented, deprecated or documented as opaque.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_DEFAULT_THEME_DEFINITION,
  createActionRegistry,
  dispatchDeclarativeAction,
  resolvePresentationTree,
  resolveTheme,
  validateUiDefinition,
} from '@postcog/core';
import { PostCogUiDefinition } from '@postcog/schemas';
import { hosted, standalone, uiWith } from '../audit/helpers';

function navUi(extra: Partial<PostCogUiDefinition> = {}): PostCogUiDefinition {
  const base = uiWith([{ id: 'n.t', type: 'text', props: { text: 'main' } }], extra);
  return {
    ...base,
    screens: [
      ...base.screens,
      { id: 's.lib', route: '/lib', title: 'Library', children: [{ id: 'n.l', type: 'text', props: { text: 'lib' } }] },
      { id: 's.adv', route: '/adv', title: 'Advanced', presentationLevel: 'advanced', children: [] },
    ],
    navigation: {
      tabs: [
        { id: 't.main', label: 'Main', screenId: 's.main' },
        { id: 't.lib', label: 'Library', labelKey: 'nav.lib', screenId: 's.lib', badgeBinding: 'libCount' },
      ],
      groups: [
        { id: 'g.core', label: 'Core', labelKey: 'nav.core', screenIds: ['s.main', 's.lib'] },
        { id: 'g.adv', label: 'Advanced', screenIds: ['s.adv'] },
      ],
    },
    ...extra,
  } as PostCogUiDefinition;
}

describe('navigation groups, preferred tab and badges', () => {
  it('exposes groups with visible screens, localized labels and user collapsed state', () => {
    const ui = navUi({ defaults: { defaultScreenId: 's.main', presentationMode: 'standard' }, strings: { en: { 'nav.core': 'Core (en)' } } });
    const tree = resolvePresentationTree({
      ui,
      hostContext: standalone(),
      state: {},
      userCustomization: { schemaVersion: '1.1.0', profileId: 'profile.a', global: { navigationPreferences: { collapsedGroupIds: ['g.core'] } } },
      localization: { language: 'en' },
    });
    // The advanced-only group disappears in standard mode; groups never invent screens.
    expect(tree.navigationGroups).toEqual([{ id: 'g.core', label: 'Core (en)', screenIds: ['s.main', 's.lib'], collapsed: true }]);
  });

  it('lands on the preferred tab, below an explicit host request and the landing preference', () => {
    const ui = navUi();
    const prefs = (p: object) => ({ schemaVersion: '1.1.0', profileId: 'profile.a', global: p }) as never;
    const land = (userCustomization: never, activeScreenId?: string) =>
      resolvePresentationTree({ ui, hostContext: standalone(), state: {}, userCustomization, activeScreenId }).activeScreenId;
    expect(land(prefs({ navigationPreferences: { preferredTabId: 't.lib' } }))).toBe('s.lib');
    expect(land(prefs({ navigationPreferences: { preferredTabId: 't.lib' } }), 's.main')).toBe('s.main');
    expect(land(prefs({ defaultLandingScreenId: 's.main', navigationPreferences: { preferredTabId: 't.lib' } }))).toBe('s.main');
    // An unknown preferred tab falls back to the definition default.
    expect(land(prefs({ navigationPreferences: { preferredTabId: 't.nope' } }))).toBe('s.main');
  });

  it('reads tab badges from state, accepting only numbers and short non-empty strings', () => {
    const ui = navUi();
    const badge = (libCount: unknown) =>
      resolvePresentationTree({ ui, hostContext: standalone(), state: { libCount } as never }).visibleTabs.find((t) => t.id === 't.lib')?.badge;
    expect(badge(3)).toBe(3);
    expect(badge('new')).toBe('new');
    expect(badge('')).toBeUndefined();
    expect(badge(true)).toBeUndefined();
    expect(badge(Number.NaN)).toBeUndefined();
    expect(String(badge('x'.repeat(100))).length).toBe(16);
  });
});

describe('root required and optional capabilities', () => {
  const ui = uiWith([{ id: 'n.go', type: 'button', props: { label: 'Go' }, action: { actionId: 'studio.go' } }], {
    requiredCapabilities: ['cap.audio'],
    optionalCapabilities: ['cap.share', 'cap.export'],
  });

  it('reports availability and the state of optional capabilities', () => {
    const none = resolvePresentationTree({ ui, hostContext: standalone(), state: {} });
    expect(none.availability).toEqual({ available: false, missingCapabilities: ['cap.audio'], unauthorizedCapabilities: [] });
    expect(none.diagnostics.some((d) => d.code === 'UI_UNAVAILABLE')).toBe(true);

    const host = standalone();
    host.capabilities = {
      'cap.audio': { supported: true, authorized: false },
      'cap.share': { supported: true, authorized: true },
    };
    const partial = resolvePresentationTree({ ui, hostContext: host, state: {} });
    expect(partial.availability.unauthorizedCapabilities).toEqual(['cap.audio']);
    expect(partial.optionalCapabilities).toEqual({ 'cap.share': true, 'cap.export': false });
  });

  it('refuses every action while the definition is unavailable', async () => {
    const calls: string[] = [];
    const registry = createActionRegistry({ 'studio.go': () => calls.push('go') });
    const hostContext = standalone();
    const res = await dispatchDeclarativeAction({
      ui, hostContext, registry, binding: { actionId: 'studio.go' }, sourceNodeId: 'n.go', screenId: 's.main', state: {},
      resolvedTree: resolvePresentationTree({ ui, hostContext, state: {} }),
    });
    expect(res.dispatched).toBe(false);
    expect(res.diagnostics[0].code).toBe('UI_UNAVAILABLE');
    expect(calls).toEqual([]);

    hostContext.capabilities = { 'cap.audio': { supported: true, authorized: true } };
    const ok = await dispatchDeclarativeAction({
      ui, hostContext, registry, binding: { actionId: 'studio.go' }, sourceNodeId: 'n.go', screenId: 's.main', state: {},
      resolvedTree: resolvePresentationTree({ ui, hostContext, state: {} }),
    });
    expect(ok.dispatched).toBe(true);
  });
});

describe('defaults.themeId', () => {
  const otherId = 'test.ocean';
  const catalog = { [otherId]: { ...BUILTIN_DEFAULT_THEME_DEFINITION, id: otherId, name: 'Ocean' } };

  it('selects the application theme in standalone mode when none is passed', () => {
    const res = resolveTheme({ hostContext: standalone(), themeCatalog: catalog, definitionThemeId: otherId });
    expect(res.theme.themeId).toBe(otherId);
  });

  it('never replaces the host theme in hosted mode', () => {
    const res = resolveTheme({ hostContext: hosted(), themeCatalog: catalog, definitionThemeId: otherId });
    expect(res.diagnostics.some((d) => d.code === 'DEFINITION_THEME_IGNORED')).toBe(true);
    expect(res.theme.themeId).not.toBe(otherId);
  });

  it('reports an unknown preferred theme', () => {
    const res = resolveTheme({ hostContext: standalone(), themeCatalog: catalog, definitionThemeId: 'no.such.theme' });
    expect(res.diagnostics.some((d) => d.code === 'THEME_NOT_FOUND')).toBe(true);
  });
});

describe('customization.optional is a deprecated alias of hideable', () => {
  const ui = uiWith([
    { id: 'n.a', type: 'text-input', field: { stateKey: 'a' }, customization: { optional: true } },
    { id: 'n.b', type: 'text-input', field: { stateKey: 'b' }, customization: { optional: true, hideable: false } },
  ]);

  it('warns on validation', () => {
    const res = validateUiDefinition(ui);
    expect(res.diagnostics.filter((d) => d.code === 'DEPRECATED_FIELD').length).toBe(2);
  });

  it('lets the user hide an `optional` node, while `hideable` wins when both are set', () => {
    const tree = resolvePresentationTree({
      ui,
      hostContext: standalone(),
      state: {},
      userCustomization: { schemaVersion: '1.1.0', profileId: 'profile.a', global: { hiddenNodeIds: ['n.a', 'n.b'] } },
    });
    const byId = (id: string) => tree.activeScreen?.children.find((n) => n.spec.id === id);
    expect(byId('n.a')?.visible).toBe(false);
    expect(byId('n.b')?.visible).toBe(true);
  });
});

describe('structural sharing', () => {
  const ui = uiWith([
    { id: 'n.a', type: 'text-input', field: { stateKey: 'a' } },
    { id: 'n.s', type: 'section', props: { label: 'S' }, children: [{ id: 'n.b', type: 'text-input', field: { stateKey: 'b' } }] },
  ]);

  it('reuses unchanged nodes and replaces only the changed path', () => {
    const t1 = resolvePresentationTree({ ui, hostContext: standalone(), state: { a: '', b: '' } });
    const t2 = resolvePresentationTree({ ui, hostContext: standalone(), state: { a: 'x', b: '' }, previousTree: t1 });
    const [a1, s1] = t1.activeScreen!.children;
    const [a2, s2] = t2.activeScreen!.children;
    expect(a2).not.toBe(a1);
    expect(a2.boundValue).toBe('x');
    expect(s2).toBe(s1);
    const t3 = resolvePresentationTree({ ui, hostContext: standalone(), state: { a: 'x', b: 'y' }, previousTree: t2 });
    expect(t3.activeScreen!.children[0]).toBe(a2);
    expect(t3.activeScreen!.children[1]).not.toBe(s2);
    expect(t3.activeScreen!.children[1].children[0].boundValue).toBe('y');
  });

  it('does not share across profiles', () => {
    const t1 = resolvePresentationTree({ ui, hostContext: standalone('profile.a'), state: {} });
    const t2 = resolvePresentationTree({ ui, hostContext: standalone('profile.b'), state: {}, previousTree: t1 });
    expect(t2.activeScreen!.children[0]).not.toBe(t1.activeScreen!.children[0]);
  });
});
