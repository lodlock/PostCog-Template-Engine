// Independent audit: hidden-field policies, protection, validation and model-specific forms (Phase F).
import { describe, expect, it } from 'vitest';
import { resolvePresentationTree, validateScreenFields } from '@postcog/core';
import { PostCogUserCustomization } from '@postcog/schemas';
import { standalone, uiWith } from './helpers';

const user = (prefs: NonNullable<PostCogUserCustomization['global']>): PostCogUserCustomization => ({
  schemaVersion: '1.0.0',
  profileId: 'profile.a',
  global: prefs,
});

describe('AUD-VIS-01 protected controls cannot be hidden through a parent container', () => {
  it('keeps a required (protected) field visible when the user hides its hideable parent section', () => {
    const ui = uiWith([
      {
        id: 'n.section',
        type: 'section',
        customization: { hideable: true },
        children: [{ id: 'n.prompt', type: 'text-input', field: { stateKey: 'prompt', required: true } }],
      },
    ]);
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), userCustomization: user({ hiddenNodeIds: ['n.section'] }), state: {} });
    const prompt = tree.activeScreen!.children[0].children[0];
    expect(prompt.protectedFromHiding).toBe(true);
    // Expected: either the parent hide is refused or the protected child stays reachable.
    expect(prompt.visible).toBe(true);
  });
});

describe('AUD-VIS-02 two nodes bound to one state key (basic/advanced variants)', () => {
  it('keeps the key in the submission when the visible variant is resolved before the hidden one', () => {
    const ui = uiWith([
      { id: 'n.temp.adv', type: 'numeric-input', presentationLevel: 'standard', field: { stateKey: 'temperature', min: 0, max: 2 } },
      { id: 'n.temp.basic', type: 'slider', visibleInModes: ['basic'], field: { stateKey: 'temperature', min: 0, max: 2, hiddenValuePolicy: 'omit-when-hidden' } },
    ], { defaults: { defaultScreenId: 's.main', presentationMode: 'standard' } });
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: { temperature: 0.7 } });
    expect(tree.activeScreen!.children[0].visible).toBe(true);
    expect(tree.effectiveSubmissionState.temperature).toBe(0.7);
  });
});

describe('AUD-VIS-03 a field made irrelevant by the selected model', () => {
  const ui = uiWith([
    {
      id: 'n.model',
      type: 'select',
      field: { stateKey: 'model', required: true, options: [{ value: 'model-a', label: 'A' }, { value: 'model-b', label: 'B' }] },
    },
    {
      id: 'n.reference',
      type: 'text-input',
      visibility: { kind: 'equals', stateKey: 'model', value: 'model-a' },
      field: { stateKey: 'referenceClip', required: true, hiddenValuePolicy: 'omit-when-hidden' },
    },
  ]);

  it('does not block submission with a required error on a field hidden because the model does not use it', () => {
    const state = { model: 'model-b' };
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state });
    expect(tree.activeScreen!.children[1].visible).toBe(false);
    expect(tree.effectiveSubmissionState).not.toHaveProperty('referenceClip');
    const result = validateScreenFields(ui, 's.main', state, tree);
    // Observed: "referenceClip is required." although the field is hidden and omitted.
    expect(result.valid).toBe(true);
  });

  it('characterization: the hidden-value policy cannot distinguish user-hidden from irrelevant', () => {
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: { model: 'model-b', referenceClip: 'stale.wav' } });
    expect(tree.activeScreen!.children[1].hiddenByReason).toBe('condition');
    // The same omit policy would also apply if a user had hidden the field: one policy per field, not per reason.
    // UPDATED (Stage 2, ADR 0007): values are now handled per reason. This field is irrelevant
    // (declared applicability), so it is excluded whatever its policy; a user-hidden field keeps
    // its value. The assertions below still hold and are kept unchanged.
    expect(tree.effectiveSubmissionState).not.toHaveProperty('referenceClip');
  });
});

describe('AUD-VIS-04 hidden optional values are not submitted unvalidated', () => {
  it('does not submit an out-of-range hidden value under preserve-skip-optional without an error', () => {
    const ui = uiWith([
      { id: 'n.seed', type: 'numeric-input', presentationLevel: 'advanced', field: { stateKey: 'seed', min: 0, max: 100, hiddenValuePolicy: 'preserve-skip-optional' } },
    ], { defaults: { defaultScreenId: 's.main', presentationMode: 'basic' } });
    const state = { seed: 99999 };
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state });
    const result = validateScreenFields(ui, 's.main', state, tree);
    const submittedInvalid = tree.effectiveSubmissionState.seed === 99999;
    // Expected: either validated (error) or not submitted. Observed: valid + submitted.
    expect(submittedInvalid && result.valid).toBe(false);
  });

  // SUPERSEDED (Stage 2, ADR 0007): this characterization recorded the defect that
  // use-default-when-hidden without a default submitted an explicit `undefined` key.
  // Original assertions:
  //   expect(Object.prototype.hasOwnProperty.call(tree.effectiveSubmissionState, 'x')).toBe(true);
  //   expect(tree.effectiveSubmissionState.x).toBeUndefined();
  // Replacement expectation: an optional hidden key with no default is excluded from the
  // submission (reason "no-default"); no explicit undefined key is sent.
  it('use-default-when-hidden without a default excludes the key (superseded characterization)', () => {
    const ui = uiWith([
      { id: 'n.x', type: 'text-input', presentationLevel: 'advanced', field: { stateKey: 'x', hiddenValuePolicy: 'use-default-when-hidden' } },
    ], { defaults: { defaultScreenId: 's.main', presentationMode: 'basic' } });
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: { x: 'draft' } });
    expect(Object.prototype.hasOwnProperty.call(tree.effectiveSubmissionState, 'x')).toBe(false);
    expect(tree.submission.x).toMatchObject({ status: 'excluded', reason: 'no-default' });
  });
});

describe('AUD-VIS-05 field values are type-checked', () => {
  it('reports an error for a non-numeric string in a numeric field with bounds', () => {
    const ui = uiWith([{ id: 'n.n', type: 'numeric-input', field: { stateKey: 'steps', min: 1, max: 50 } }]);
    const state = { steps: 'abc' };
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state });
    expect(validateScreenFields(ui, 's.main', state, tree).valid).toBe(false);
  });
});

describe('AUD-VIS-06 positive: user hiding, protection and policy gates', () => {
  it('blocks hiding a required node and honours allowUserFieldHiding=false', () => {
    const ui = uiWith([
      { id: 'n.req', type: 'text-input', field: { stateKey: 'r', required: true } },
      { id: 'n.opt', type: 'text-input', customization: { hideable: true }, field: { stateKey: 'o' } },
    ]);
    const prefs = user({ hiddenNodeIds: ['n.req', 'n.opt'] });
    const t1 = resolvePresentationTree({ ui, hostContext: standalone(), userCustomization: prefs, state: {} });
    expect(t1.activeScreen!.children.map((c) => c.visible)).toEqual([true, false]);
    const t2 = resolvePresentationTree({ ui, hostContext: standalone('profile.a', { allowUserFieldHiding: false }), userCustomization: prefs, state: {} });
    expect(t2.activeScreen!.children.map((c) => c.visible)).toEqual([true, true]);
  });

  it('distinguishes capability-unsupported from capability-unauthorized', () => {
    const ui = uiWith([
      { id: 'n.a', type: 'text', requiredCapabilities: ['cap.a'], props: { text: 'a' } },
      { id: 'n.b', type: 'text', requiredCapabilities: ['cap.b'], props: { text: 'b' } },
    ]);
    const hostContext = { ...standalone(), capabilities: { 'cap.b': { supported: true, authorized: false } } };
    const tree = resolvePresentationTree({ ui, hostContext, state: {} });
    expect(tree.activeScreen!.children.map((c) => c.hiddenByReason)).toEqual(['capability-unsupported', 'capability-unauthorized']);
  });
});
