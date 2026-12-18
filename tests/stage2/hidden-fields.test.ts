// Stage 2 regression tests: hidden-field semantics per reason and shared inputs (ADR 0007).
import { describe, expect, it } from 'vitest';
import { resolvePresentationTree, validateScreenFields } from '@postcog/core';
import { ComponentNodeSpec, PostCogUiDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { standalone, uiWith } from '../audit/helpers';

const user = (prefs: NonNullable<PostCogUserCustomization['global']>): PostCogUserCustomization => ({
  schemaVersion: '1.1.0',
  profileId: 'profile.a',
  global: prefs,
});

function resolve(ui: PostCogUiDefinition, state: Record<string, unknown>, extra: Partial<Parameters<typeof resolvePresentationTree>[0]> = {}) {
  const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: state as never, ...extra });
  const validation = validateScreenFields(ui, 's.main', state as never, tree);
  return { tree, validation };
}

const basicMode = { defaults: { defaultScreenId: 's.main', presentationMode: 'basic' as const } };

describe('A: irrelevant fields (applicability, capabilities)', () => {
  const ui = uiWith([
    { id: 'n.model', type: 'select', field: { stateKey: 'model', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } },
    {
      id: 'n.ref',
      type: 'text-input',
      visibility: { kind: 'equals', stateKey: 'model', value: 'a' },
      field: { stateKey: 'ref', required: true, hiddenValuePolicy: 'preserve-and-validate' },
    },
    { id: 'n.gpu', type: 'numeric-input', requiredCapabilities: ['cap.gpu'], field: { stateKey: 'layers', required: true, min: 1 } },
  ]);

  it('preserves the draft, excludes it from submission and never blocks on required', () => {
    const state = { model: 'b', ref: 'kept-draft', layers: 999 };
    const { tree, validation } = resolve(ui, state);
    expect(validation.valid).toBe(true);
    expect(tree.effectiveSubmissionState).toEqual({ model: 'b' });
    expect(tree.submission.ref).toMatchObject({ status: 'excluded', reason: 'irrelevant' });
    expect(tree.submission.layers).toMatchObject({ status: 'excluded', reason: 'irrelevant' });
    expect(state.ref).toBe('kept-draft');
    const refNode = tree.activeScreen!.children[1];
    expect(refNode.relevant).toBe(false);
    expect(refNode.hiddenCategory).toBe('irrelevant');
  });

  it('becomes required again once applicable', () => {
    const { validation } = resolve(ui, { model: 'a' });
    expect(validation.errors.map((e) => e.stateKey)).toEqual(['ref']);
  });

  it('propagates irrelevance to descendants of an irrelevant container', () => {
    const nested = uiWith([
      {
        id: 'n.box',
        type: 'section',
        visibility: { kind: 'truthy', stateKey: 'advancedEnabled' },
        children: [{ id: 'n.inner', type: 'text-input', field: { stateKey: 'inner', required: true } }],
      },
    ]);
    const { tree, validation } = resolve(nested, { inner: 'x' });
    expect(validation.valid).toBe(true);
    expect(tree.activeScreen!.children[0].children[0].hiddenCategory).toBe('irrelevant');
    expect(tree.effectiveSubmissionState).not.toHaveProperty('inner');
  });
});

describe('B/C: user- and presentation-hidden relevant fields', () => {
  const advancedSeed: ComponentNodeSpec = {
    id: 'n.seed',
    type: 'numeric-input',
    presentationLevel: 'advanced',
    field: { stateKey: 'seed', required: true, min: 0, max: 100 },
  };

  it('submits an already valid hidden default without forcing the user to reveal it', () => {
    const ui = uiWith([advancedSeed], { ...basicMode, defaults: { ...basicMode.defaults, stateDefaults: { seed: 42 } } });
    const { tree, validation } = resolve(ui, {});
    expect(validation.valid).toBe(true);
    expect(tree.effectiveSubmissionState.seed).toBe(42);
    expect(tree.submission.seed).toMatchObject({ status: 'submitted', binding: 'hidden', hiddenCategory: 'presentation', defaultApplied: true });
  });

  it('retains a hidden relevant value as is', () => {
    const ui = uiWith([advancedSeed], basicMode);
    const { tree, validation } = resolve(ui, { seed: 7 });
    expect(validation.valid).toBe(true);
    expect(tree.effectiveSubmissionState.seed).toBe(7);
  });

  it('reports a missing hidden required value with a recovery path that reveals it', () => {
    const ui = uiWith([advancedSeed], basicMode);
    const { validation } = resolve(ui, {});
    expect(validation.valid).toBe(false);
    expect(validation.errors[0]).toMatchObject({
      stateKey: 'seed',
      code: 'required',
      recovery: { screenId: 's.main', nodeId: 'n.seed', revealNodeIds: ['n.seed'], hiddenCategory: 'presentation' },
    });
    const revealed = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, revealNodeIds: ['n.seed'] });
    expect(revealed.activeScreen!.children[0].visible).toBe(true);
    expect(revealed.activeScreen!.children[0].revealed).toBe(true);
  });

  it('validates an invalid hidden value and offers recovery', () => {
    const ui = uiWith([advancedSeed], basicMode);
    const { validation } = resolve(ui, { seed: 500 });
    expect(validation.errors[0]).toMatchObject({ code: 'max', recovery: { revealNodeIds: ['n.seed'] } });
    expect(validation.errors[0].message).not.toContain('500');
  });

  it('treats a user-hidden optional field as relevant and reveals it on error', () => {
    const ui = uiWith([
      { id: 'n.note', type: 'text-input', customization: { hideable: true }, field: { stateKey: 'note', maxLength: 3 } },
    ]);
    const { tree, validation } = resolve(ui, { note: 'too long' }, { userCustomization: user({ hiddenNodeIds: ['n.note'] }) });
    expect(tree.activeScreen!.children[0].hiddenCategory).toBe('user');
    expect(tree.effectiveSubmissionState.note).toBe('too long');
    expect(validation.errors[0].recovery).toMatchObject({ revealNodeIds: ['n.note'], hiddenCategory: 'user' });
    const revealed = resolvePresentationTree({
      ui, hostContext: standalone(), state: { note: 'too long' },
      userCustomization: user({ hiddenNodeIds: ['n.note'] }), revealNodeIds: ['n.note'],
    });
    expect(revealed.activeScreen!.children[0].visible).toBe(true);
  });

  it('displayWhen hides presentation-only and keeps the value relevant', () => {
    const ui = uiWith([
      { id: 'n.opt', type: 'text-input', displayWhen: { kind: 'truthy', stateKey: 'showDetails' }, field: { stateKey: 'detail', required: true } },
    ]);
    const { tree, validation } = resolve(ui, { detail: 'x' });
    expect(tree.activeScreen!.children[0]).toMatchObject({ visible: false, hiddenByReason: 'display-condition', hiddenCategory: 'presentation', relevant: true });
    expect(tree.effectiveSubmissionState.detail).toBe('x');
    expect(validation.valid).toBe(true);
    expect(resolve(ui, {}).validation.errors[0].recovery?.revealNodeIds).toEqual(['n.opt']);
  });

  it('a collapsed section is not irrelevant: values submit and recovery expands it', () => {
    const ui = uiWith([
      {
        id: 'n.panel',
        type: 'collapsible-panel',
        customization: { defaultCollapsed: true },
        children: [{ id: 'n.inner', type: 'text-input', field: { stateKey: 'inner', required: true } }],
      },
    ]);
    const filled = resolve(ui, { inner: 'v' });
    expect(filled.tree.effectiveSubmissionState.inner).toBe('v');
    expect(filled.validation.valid).toBe(true);
    const empty = resolve(ui, {});
    expect(empty.validation.errors[0].recovery?.revealNodeIds).toEqual(['n.panel']);
    const revealed = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, revealNodeIds: ['n.inner'] });
    expect(revealed.activeScreen!.children[0].collapsed).toBe(false);
  });

  it('reveal never overrides irrelevance', () => {
    const ui = uiWith([{ id: 'n.cap', type: 'text-input', requiredCapabilities: ['cap.none'], field: { stateKey: 'c' } }]);
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, revealNodeIds: ['n.cap'] });
    expect(tree.activeScreen!.children[0].visible).toBe(false);
  });
});

describe('hidden-value policies', () => {
  const field = (policy: NonNullable<ComponentNodeSpec['field']>['hiddenValuePolicy'], extra = {}): ComponentNodeSpec => ({
    id: 'n.f', type: 'numeric-input', presentationLevel: 'advanced', field: { stateKey: 'f', min: 0, max: 10, hiddenValuePolicy: policy, ...extra },
  });

  it('omit-when-hidden excludes an optional value', () => {
    const { tree } = resolve(uiWith([field('omit-when-hidden')], basicMode), { f: 3 });
    expect(tree.submission.f).toMatchObject({ status: 'excluded', reason: 'omitted' });
  });

  it('use-default-when-hidden submits the declared default', () => {
    const ui = uiWith([field('use-default-when-hidden')], { defaults: { ...basicMode.defaults, stateDefaults: { f: 5 } } });
    expect(resolve(ui, { f: 9 }).tree.effectiveSubmissionState.f).toBe(5);
  });

  it('preserve-skip-optional drops an invalid hidden optional value with a diagnostic', () => {
    const { tree, validation } = resolve(uiWith([field('preserve-skip-optional')], basicMode), { f: 99 });
    expect(tree.effectiveSubmissionState).not.toHaveProperty('f');
    expect(tree.diagnostics.some((d) => d.code === 'HIDDEN_VALUE_DROPPED')).toBe(true);
    expect(validation.valid).toBe(true);
    expect(resolve(uiWith([field('preserve-skip-optional')], basicMode), { f: 4 }).tree.effectiveSubmissionState.f).toBe(4);
  });

  it('a required field cannot be omitted or skipped while hidden', () => {
    const { tree, validation } = resolve(uiWith([field('omit-when-hidden', { required: true })], basicMode), {});
    expect(tree.diagnostics.some((d) => d.code === 'HIDDEN_POLICY_CONFLICT')).toBe(true);
    expect(validation.errors[0]).toMatchObject({ code: 'required' });
  });
});

describe('shared stateKey behaviour is deterministic and order-independent', () => {
  const variants = (order: 'adv-first' | 'basic-first'): ComponentNodeSpec[] => {
    const adv: ComponentNodeSpec = { id: 'n.adv', type: 'numeric-input', presentationLevel: 'standard', field: { stateKey: 't', min: 0, max: 2 } };
    const basic: ComponentNodeSpec = { id: 'n.basic', type: 'slider', visibleInModes: ['basic'], field: { stateKey: 't', min: 0, max: 2, hiddenValuePolicy: 'omit-when-hidden' } };
    return order === 'adv-first' ? [adv, basic] : [basic, adv];
  };

  for (const mode of ['basic', 'standard', 'advanced'] as const) {
    it(`gives the same submission in ${mode} mode regardless of order`, () => {
      const defaults = { defaultScreenId: 's.main', presentationMode: mode };
      const a = resolve(uiWith(variants('adv-first'), { defaults }), { t: 0.7 });
      const b = resolve(uiWith(variants('basic-first'), { defaults }), { t: 0.7 });
      expect(a.tree.effectiveSubmissionState).toEqual(b.tree.effectiveSubmissionState);
      expect(a.tree.effectiveSubmissionState.t).toBe(0.7);
      expect(a.validation.valid).toBe(b.validation.valid);
    });
  }

  it('merges per-node constraints to the strictest and reports conflicts', () => {
    const ui = uiWith([
      { id: 'n.a', type: 'numeric-input', field: { stateKey: 'x', min: 0, max: 10, hiddenValuePolicy: 'omit-when-hidden' } },
      { id: 'n.b', type: 'numeric-input', field: { stateKey: 'x', min: 2, max: 8 } },
    ]);
    const { tree, validation } = resolve(ui, { x: 9 });
    expect(tree.inputDefinitions.x).toMatchObject({ min: 2, max: 8, hiddenValuePolicy: 'preserve-and-validate', source: 'fields' });
    expect(tree.diagnostics.some((d) => d.code === 'INPUT_DEFINITION_CONFLICT')).toBe(true);
    expect(validation.valid).toBe(false);
  });

  it('a shared input definition is authoritative over node field constraints', () => {
    const ui = uiWith(
      [
        { id: 'n.a', type: 'numeric-input', field: { stateKey: 'x', max: 1 } },
        { id: 'n.b', type: 'slider', presentationLevel: 'advanced', field: { stateKey: 'x' } },
      ],
      { inputs: { x: { type: 'integer', required: true, min: 0, max: 100, default: 10 } } }
    );
    const ok = resolve(ui, { x: 50 });
    expect(ok.validation.valid).toBe(true);
    expect(ok.tree.inputDefinitions.x.source).toBe('inputs');
    expect(resolve(ui, { x: 1.5 }).validation.errors[0].code).toBe('not-integer');
    expect(resolve(ui, {}).validation.errors[0].code).toBe('required');
  });
});

describe('type checks and value-free messages (PTE-AUD-023)', () => {
  it('rejects wrong types per component and input type', () => {
    const ui = uiWith([
      { id: 'n.n', type: 'numeric-input', field: { stateKey: 'n' } },
      { id: 'n.b', type: 'toggle', field: { stateKey: 'b' } },
      { id: 'n.s', type: 'text-input', field: { stateKey: 's' } },
      { id: 'n.o', type: 'select', field: { stateKey: 'o', options: [{ value: 'x', label: 'X' }] } },
    ]);
    const { validation } = resolve(ui, { n: '12', b: 'yes', s: 5, o: 'secret-token-value' });
    expect(validation.errors.map((e) => [e.stateKey, e.code])).toEqual([
      ['n', 'type'], ['b', 'type'], ['s', 'type'], ['o', 'option'],
    ]);
    expect(JSON.stringify(validation)).not.toContain('secret-token-value');
  });

  it('validates runtime option lists and fails closed when the source is missing', () => {
    const ui = uiWith([{ id: 'n.m', type: 'select', field: { stateKey: 'm', optionsSource: 'models' } }]);
    const sources = { models: [{ value: 'm1', label: 'M1' }] };
    expect(resolve(ui, { m: 'm1' }, { optionSources: sources }).validation.valid).toBe(true);
    expect(resolve(ui, { m: 'm2' }, { optionSources: sources }).validation.valid).toBe(false);
    expect(resolve(ui, { m: 'm1' }).validation.valid).toBe(false);
  });
});

describe('protected controls and container hiding (PTE-AUD-018)', () => {
  it('refuses to hide a container holding a required control', () => {
    const ui = uiWith([
      {
        id: 'n.section', type: 'section', customization: { hideable: true },
        children: [{ id: 'n.req', type: 'text-input', field: { stateKey: 'r', required: true } }],
      },
    ]);
    const { tree } = resolve(ui, {}, { userCustomization: user({ hiddenNodeIds: ['n.section'] }) });
    expect(tree.activeScreen!.children[0].visible).toBe(true);
    expect(tree.diagnostics.some((d) => d.code === 'CUSTOMIZATION_BLOCKED_PROTECTED_NODE')).toBe(true);
  });

  it('still allows hiding a container of optional controls', () => {
    const ui = uiWith([
      { id: 'n.section', type: 'section', customization: { hideable: true }, children: [{ id: 'n.opt', type: 'text-input', field: { stateKey: 'o' } }] },
    ]);
    const { tree } = resolve(ui, { o: 'kept' }, { userCustomization: user({ hiddenNodeIds: ['n.section'] }) });
    expect(tree.activeScreen!.children[0].visible).toBe(false);
    expect(tree.activeScreen!.children[0].children[0].hiddenCategory).toBe('user');
    expect(tree.effectiveSubmissionState.o).toBe('kept');
  });
});

describe('required nodes and degraded screens', () => {
  it('blocks the screen when a required node needs a missing capability', () => {
    const ui = uiWith([{ id: 'n.cam', type: 'studio:camera', required: true, requiredCapabilities: ['cap.camera'] }]);
    const { tree } = resolve(ui, {});
    expect(tree.activeScreen!.blockingNodeIds).toEqual(['n.cam']);
  });

  it('does not block for an optional node', () => {
    const ui = uiWith([{ id: 'n.cam', type: 'studio:camera', requiredCapabilities: ['cap.camera'] }]);
    expect(resolve(ui, {}).tree.activeScreen!.blockingNodeIds).toEqual([]);
  });
});

describe('validation inputs', () => {
  it('rejects invalid shared input definitions and reports ignored node constraints', async () => {
    const { validateUiDefinition } = await import('@postcog/core');
    const bad = validateUiDefinition(uiWith([], { inputs: { x: { type: 'number', min: 5, max: 1 } } }));
    expect(bad.diagnostics.some((d) => d.code === 'INVALID_INPUT_DEFINITION')).toBe(true);
    const badDefault = validateUiDefinition(uiWith([], { inputs: { x: { type: 'number', max: 1, default: 3 } } }));
    expect(badDefault.valid).toBe(false);
    const ignored = validateUiDefinition(
      uiWith([{ id: 'n.a', type: 'numeric-input', field: { stateKey: 'x', max: 1 } }], { inputs: { x: { type: 'number' } } })
    );
    expect(ignored.valid).toBe(true);
    expect(ignored.diagnostics.some((d) => d.code === 'INPUT_FIELD_CONSTRAINT_IGNORED')).toBe(true);
    const reserved = validateUiDefinition(uiWith([{ id: 'n.p', type: 'pte:unsupported' }]));
    expect(reserved.valid).toBe(false);
  });
});
