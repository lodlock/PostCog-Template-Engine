// Independent audit: action dispatch (Phase G-D), profile isolation (G-E), transactional store (G-F).
import { describe, expect, it } from 'vitest';
import {
  createActionRegistry,
  dispatchDeclarativeAction,
  PteConfigurationStore,
  resolvePresentationTree,
} from '@postcog/core';
import { PostCogThemeDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { hosted, standalone, uiWith } from './helpers';

const promptUi = uiWith([
  { id: 'n.prompt', type: 'text-input', field: { stateKey: 'prompt', required: true }, props: { label: 'Prompt' } },
  {
    id: 'n.go',
    type: 'button',
    enabledWhen: { kind: 'truthy', stateKey: 'ready' },
    action: { actionId: 'music.generate', validateScreenBeforeDispatch: true },
    props: { label: 'Go' },
  },
]);

describe('AUD-DSP-01 allowedActionPrefixes respects namespace boundaries', () => {
  it('blocks "musicx.delete" when only the "music" prefix is allowed', async () => {
    const registry = createActionRegistry({ 'musicx.delete': () => 'deleted' });
    const hostContext = hosted('profile.a', { allowedActionPrefixes: ['music'] });
    const tree = resolvePresentationTree({ ui: promptUi, hostContext, state: { prompt: 'x' } });
    const res = await dispatchDeclarativeAction({
      ui: promptUi, hostContext, resolvedTree: tree, registry,
      binding: { actionId: 'musicx.delete' }, sourceNodeId: 'n.go', screenId: 's.main', state: { prompt: 'x' },
    });
    expect(res.dispatched).toBe(false);
  });
});

describe('AUD-DSP-02 dispatch re-checks the source node presentation state', () => {
  it('refuses to dispatch the action of a node the resolved tree marks disabled', async () => {
    const registry = createActionRegistry({ 'music.generate': () => 'ran' });
    const hostContext = standalone();
    const state = { prompt: 'x', ready: false };
    const tree = resolvePresentationTree({ ui: promptUi, hostContext, state });
    const goNode = tree.activeScreen!.children[1];
    expect(goNode.enabled).toBe(false);
    const res = await dispatchDeclarativeAction({
      ui: promptUi, hostContext, resolvedTree: tree, registry,
      binding: goNode.spec.action!, sourceNodeId: 'n.go', screenId: 's.main', state,
    });
    expect(res.dispatched).toBe(false);
  });
});

describe('AUD-DSP-03 validated state and submitted state are the same snapshot', () => {
  it('does not hand the handler an empty required field that validation never saw', async () => {
    let received: unknown;
    const registry = createActionRegistry({ 'music.generate': (req) => { received = req.state.prompt; } });
    const hostContext = standalone();
    // Tree resolved before the user typed (stale), dispatch called with the fresh state.
    const staleTree = resolvePresentationTree({ ui: promptUi, hostContext, state: { prompt: '', ready: true } });
    const res = await dispatchDeclarativeAction({
      ui: promptUi, hostContext, resolvedTree: staleTree, registry,
      binding: { actionId: 'music.generate', validateScreenBeforeDispatch: true },
      sourceNodeId: 'n.go', screenId: 's.main', state: { prompt: 'typed', ready: true },
    });
    // Either reject the stale tree, or submit exactly what was validated.
    if (res.dispatched) {
      expect(received).toBe('typed');
    } else {
      expect(res.dispatched).toBe(false);
    }
  });

  // SUPERSEDED (Stage 2, ADR 0008): this characterization recorded that a tree resolved for
  // profile A was dispatched under profile B. Original assertions:
  //   expect(res.dispatched).toBe(true);
  //   expect(res.result).toBe('profile.b');
  // Replacement expectation: the dispatch is refused with STALE_DISPATCH.
  it('a stale tree from another profile is refused (superseded characterization)', async () => {
    const registry = createActionRegistry({ 'music.generate': (req) => req.profileId });
    const treeForA = resolvePresentationTree({ ui: promptUi, hostContext: standalone('profile.a'), state: { prompt: 'a' } });
    const res = await dispatchDeclarativeAction({
      ui: promptUi, hostContext: standalone('profile.b'), resolvedTree: treeForA, registry,
      binding: { actionId: 'music.generate' }, sourceNodeId: 'n.go', screenId: 's.main', state: { prompt: 'a' },
    });
    expect(res.dispatched).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toContain('STALE_DISPATCH');
  });

  // SUPERSEDED (Stage 2, ADR 0008): this characterization recorded that a throwing handler
  // rejected the dispatch promise with the raw error. Original assertion:
  //   await expect(dispatchDeclarativeAction(...)).rejects.toThrow('handler failed');
  // Replacement expectation: dispatch resolves with a structured, sanitized failure
  // (ACTION_HANDLER_FAILED) and the raw error text appears nowhere in the result.
  it('a throwing handler yields a structured, sanitized failure (superseded characterization)', async () => {
    const registry = createActionRegistry({ 'music.generate': () => { throw new Error('handler failed: secret=abc'); } });
    const hostContext = standalone();
    const state = { prompt: 'x', ready: true };
    const tree = resolvePresentationTree({ ui: promptUi, hostContext, state });
    const res = await dispatchDeclarativeAction({
      ui: promptUi, hostContext, resolvedTree: tree, registry,
      binding: { actionId: 'music.generate' }, sourceNodeId: 'n.go', screenId: 's.main', state,
    });
    expect(res.dispatched).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toContain('ACTION_HANDLER_FAILED');
    expect(JSON.stringify(res)).not.toContain('secret=abc');
  });

  it('positive: unregistered and prototype-named action ids never resolve to a function', async () => {
    const registry = createActionRegistry();
    for (const actionId of ['toString', 'constructor', 'hasOwnProperty']) {
      expect(registry.get(actionId)).toBeUndefined();
    }
  });
});

const themeA: PostCogThemeDefinition = {
  schemaVersion: '1.0.0', id: 'host.brand', name: 'Host Brand', version: '1.0.0',
  appearances: { light: { colors: { accent: '#017279' } } },
};

describe('AUD-STO-01 untrusted theme import cannot shadow a trusted theme id', () => {
  it('keeps the registered trusted theme when an import reuses its id', () => {
    const store = new PteConfigurationStore();
    store.registerTrustedTheme(themeA);
    store.importThemeJson(JSON.stringify({ ...themeA, name: 'Imposter', appearances: { light: { colors: { accent: '#FF00FF' } } } }));
    expect(store.getThemeCatalogRecord()['host.brand'].name).toBe('Host Brand');
  });
});

describe('AUD-STO-02 store does not share mutable state with callers', () => {
  it('a caller mutating a returned customization does not change stored preferences', () => {
    const store = new PteConfigurationStore();
    store.importUserCustomizationJson('profile.a', { schemaVersion: '1.0.0', profileId: 'profile.a', global: { hiddenNodeIds: [] } });
    const got = store.getProfileCustomization('profile.a')!;
    got.global!.hiddenNodeIds!.push('n.injected');
    expect(store.getProfileCustomization('profile.a')!.global!.hiddenNodeIds).toEqual([]);
  });

  it('setProfileCustomization validates its input like import does', () => {
    const store = new PteConfigurationStore();
    const unsafe = { schemaVersion: '99.0.0', profileId: 'profile.a', global: { activeThemeId: '../etc' } } as unknown as PostCogUserCustomization;
    expect(store.setProfileCustomization('profile.a', unsafe)).toBe(false);
  });
});

describe('AUD-STO-03 positive: transactional import and profile isolation (in-memory)', () => {
  it('invalid imports leave active state untouched and diagnostics carry no payload values', () => {
    const store = new PteConfigurationStore({ theme: themeA });
    const out = store.importThemeJson('{"schemaVersion":"1.0.0","id":"x","name":"x","version":"1.0.0","appearances":{"light":{"colors":{"accent":"javascript:SECRET_TOKEN_123"}}}}');
    expect(out.accepted).toBe(false);
    expect(store.getActiveTheme().id).toBe('host.brand');
    expect(JSON.stringify(out.diagnostics)).not.toContain('SECRET_TOKEN_123');
  });

  it('identical module ids in two profiles stay isolated through export, import and reset', () => {
    const store = new PteConfigurationStore();
    store.importUserCustomizationJson('profile.a', { schemaVersion: '1.0.0', profileId: 'profile.a', modules: { 'audit.module': { presentationMode: 'basic' } } });
    store.importUserCustomizationJson('profile.b', { schemaVersion: '1.0.0', profileId: 'profile.b', modules: { 'audit.module': { presentationMode: 'advanced' } } });
    const exportedA = store.exportUserCustomizationJson('profile.a');
    expect(store.importUserCustomizationJson('profile.b', exportedA).accepted).toBe(false);
    store.resetProfileCustomization('profile.a');
    expect(store.getProfileCustomization('profile.b')!.modules!['audit.module'].presentationMode).toBe('advanced');
    const ui = uiWith([{ id: 'n.adv', type: 'text', presentationLevel: 'advanced', props: { text: 'x' } }]);
    const treeB = resolvePresentationTree({ ui, hostContext: hosted('profile.b'), userCustomization: store.getProfileCustomization('profile.a'), state: {} });
    expect(treeB.diagnostics.map((d) => d.code)).toContain('PROFILE_SCOPE_MISMATCH');
  });
});
