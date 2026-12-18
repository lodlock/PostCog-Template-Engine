// Stage 3B: the `field.readOnly` contract (schema 1.1), as decided by the owner.
//
// - hidden, disabled, read-only and protected are distinct, independent states;
// - read-only is a presentation and interaction constraint, not an authorization boundary: the host
//   still sets values, validation is unchanged and protection rules are not affected;
// - when readOnly is omitted (or false), nothing changes for existing definitions.
import fs from 'node:fs';
import path from 'node:path';
import React, { useState } from 'react';
import TestRenderer, { act, ReactTestInstance } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import {
  ResolvedNode,
  ResolvedPresentationTree,
  resolvePresentationTree,
  validateScreenFields,
  validateUiDefinition,
} from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { ComponentNodeSpec, FieldBindingSpec, JsonPrimitive, PostCogUiDefinition, PostCogUserCustomization } from '@postcog/schemas';
import { standalone, uiWith } from '../audit/helpers';

type State = Record<string, JsonPrimitive | JsonPrimitive[]>;
const ROOT = path.resolve(__dirname, '..', '..');

function resolve(ui: PostCogUiDefinition, state: State = {}, userCustomization?: PostCogUserCustomization): ResolvedPresentationTree {
  return resolvePresentationTree({ ui, hostContext: standalone(), state, userCustomization });
}

function nodes(tree: ResolvedPresentationTree): ResolvedNode[] {
  const out: ResolvedNode[] = [];
  const walk = (list: ResolvedNode[]) => {
    for (const n of list) {
      out.push(n);
      walk(n.children);
    }
  };
  for (const s of tree.screens) walk(s.children);
  return out;
}

const node = (tree: ResolvedPresentationTree, id: string): ResolvedNode => {
  const found = nodes(tree).find((n) => n.spec.id === id);
  if (!found) throw new Error(`node ${id} not resolved`);
  return found;
};

function field(id: string, type: string, f: Partial<FieldBindingSpec>, extra: Partial<ComponentNodeSpec> = {}): ComponentNodeSpec {
  return { id, type, field: { stateKey: id.replace('n.', ''), ...f }, ...extra } as ComponentNodeSpec;
}

function customization(hiddenNodeIds: string[]): PostCogUserCustomization {
  return { schemaVersion: '1.1.0', profileId: 'profile.a', modules: { 'audit.module': { hiddenNodeIds } } } as PostCogUserCustomization;
}

/** Strips identity-only differences so two resolutions can be compared structurally. */
function shape(tree: ResolvedPresentationTree): unknown {
  return nodes(tree).map(({ spec, children, ...rest }) => ({ id: spec.id, childCount: children.length, ...rest }));
}

describe('readOnly: backward compatibility', () => {
  const committed = ['templates/music-studio.ui.json', 'fixtures/valid/minimal-app.ui.json', 'fixtures/valid/music-module.ui.json', 'scripts/packed-consumer/template.ui.json'];

  it.each(committed)('%s validates unchanged and resolves no readOnly node', (file) => {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
    expect(raw).not.toContain('readOnly');
    const result = validateUiDefinition(raw);
    expect(result.valid).toBe(true);
    const ui = result.value!;
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {} });
    const resolved = nodes(tree);
    expect(resolved.length).toBeGreaterThan(0);
    for (const n of resolved) expect('readOnly' in n).toBe(false);
  });

  it('readOnly: false resolves exactly like an omitted readOnly', () => {
    const children = (ro?: boolean): ComponentNodeSpec[] => [
      field('n.t', 'text-input', ro === undefined ? {} : { readOnly: ro }),
      field('n.s', 'slider', { min: 0, max: 10, ...(ro === undefined ? {} : { readOnly: ro }) }),
      field('n.g', 'toggle', ro === undefined ? {} : { readOnly: ro }),
    ];
    const state = { t: 'a', s: 3, g: true };
    const omitted = resolve(uiWith(children()), state);
    const explicitFalse = resolve(uiWith(children(false)), state);
    expect(shape(explicitFalse)).toEqual(shape(omitted));
    expect(explicitFalse.submission).toEqual(omitted.submission);
    expect(explicitFalse.effectiveSubmissionState).toEqual(omitted.effectiveSubmissionState);
    expect(explicitFalse.diagnostics).toEqual(omitted.diagnostics);
  });

  it('rendered controls are identical when readOnly is omitted or false', () => {
    const render = (ro?: boolean) => {
      const ui = uiWith([
        field('n.t', 'text-input', ro === undefined ? {} : { readOnly: ro }),
        field('n.g', 'toggle', ro === undefined ? {} : { readOnly: ro }),
        field('n.o', 'select', { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], ...(ro === undefined ? {} : { readOnly: ro }) }),
        field('n.s', 'slider', { min: 0, max: 10, ...(ro === undefined ? {} : { readOnly: ro }) }),
      ]);
      let r!: TestRenderer.ReactTestRenderer;
      act(() => {
        r = TestRenderer.create(
          <PteRenderer ui={ui} hostContext={standalone()} state={{ t: 'x', g: false, o: 'a', s: 4 }} onStateChange={() => {}} onDispatchAction={() => {}} />
        );
      });
      return JSON.stringify(r.toJSON());
    };
    expect(render(false)).toBe(render(undefined));
  });

  it('a non-boolean readOnly is rejected by validation', () => {
    const ui = uiWith([field('n.t', 'text-input', { readOnly: 'yes' as unknown as boolean })]);
    expect(validateUiDefinition(ui).valid).toBe(false);
    expect(validateUiDefinition(uiWith([field('n.t', 'text-input', { readOnly: true })])).valid).toBe(true);
  });
});

describe('readOnly: distinct from hidden, disabled and protected', () => {
  it('read-only does not disable: enabled stays true and no disabled reason is set', () => {
    const n = node(resolve(uiWith([field('n.t', 'text-input', { readOnly: true })])), 'n.t');
    expect(n.readOnly).toBe(true);
    expect(n.enabled).toBe(true);
    expect(n.disabledByReason).toBeUndefined();
    expect(n.visible).toBe(true);
    expect(n.relevant).toBe(true);
  });

  it('disabled and read-only are resolved independently', () => {
    const ui = uiWith([
      field('n.gate', 'toggle', {}),
      field('n.t', 'text-input', { readOnly: true }, { enabledWhen: { kind: 'truthy', stateKey: 'gate' } }),
    ]);
    const off = node(resolve(ui, { gate: false, t: 'x' }), 'n.t');
    expect(off.enabled).toBe(false);
    expect(off.disabledByReason).toBe('condition');
    expect(off.readOnly).toBe(true);
    const on = node(resolve(ui, { gate: true, t: 'x' }), 'n.t');
    expect(on.enabled).toBe(true);
    expect(on.readOnly).toBe(true);
  });

  it('read-only does not protect a field from user hiding', () => {
    const ui = uiWith([field('n.t', 'text-input', { readOnly: true }, { customization: { hideable: true } })]);
    const tree = resolve(ui, { t: 'x' }, customization(['n.t']));
    const n = node(tree, 'n.t');
    expect(n.protectedFromHiding).toBe(false);
    expect(n.visible).toBe(false);
    expect(n.hiddenByReason).toBe('user-hidden');
    expect(n.readOnly).toBe(true);
  });

  it('read-only does not remove protection: a protected read-only field still cannot be hidden', () => {
    const plain = uiWith([field('n.t', 'text-input', {})]);
    const ro = uiWith([field('n.t', 'text-input', { readOnly: true })]);
    const a = node(resolve(plain, { t: 'x' }, customization(['n.t'])), 'n.t');
    const b = node(resolve(ro, { t: 'x' }, customization(['n.t'])), 'n.t');
    expect(b.protectedFromHiding).toBe(a.protectedFromHiding);
    expect(b.protectedReason).toBe(a.protectedReason);
    expect(b.visible).toBe(a.visible);
    expect(a.protectedFromHiding).toBe(true);
    expect(b.visible).toBe(true);
  });

  it('a hidden read-only field keeps the same submission treatment as a hidden editable one', () => {
    const make = (ro: boolean) =>
      uiWith([field('n.t', 'text-input', ro ? { readOnly: true } : {}, { customization: { hideable: true } })]);
    const a = resolve(make(false), { t: 'x' }, customization(['n.t']));
    const b = resolve(make(true), { t: 'x' }, customization(['n.t']));
    expect(b.submission).toEqual(a.submission);
    expect(b.effectiveSubmissionState).toEqual(a.effectiveSubmissionState);
  });
});

describe('readOnly: not an authorization boundary', () => {
  it('validation is unchanged: a required read-only field with no value still fails', () => {
    const make = (ro: boolean) => uiWith([field('n.t', 'text-input', { required: true, ...(ro ? { readOnly: true } : {}) })]);
    const validate = (ui: PostCogUiDefinition) => validateScreenFields(ui, 's.main', {}, resolve(ui, {}));
    const editable = validate(make(false));
    const readOnly = validate(make(true));
    expect(editable.valid).toBe(false);
    expect(readOnly.valid).toBe(editable.valid);
    expect(readOnly.errors.map((e) => e.stateKey)).toEqual(editable.errors.map((e) => e.stateKey));
  });

  it('the host can still set a read-only value (state is host-owned)', () => {
    let setExternal!: (s: State) => void;
    const changes: Array<[string, unknown]> = [];
    function Host() {
      const [state, setState] = useState<State>({ t: 'first', s: 2 });
      setExternal = (patch) => setState((p) => ({ ...p, ...patch }));
      return (
        <PteRenderer
          ui={uiWith([field('n.t', 'text-input', { readOnly: true }), field('n.s', 'slider', { min: 0, max: 10, readOnly: true })])}
          hostContext={standalone()}
          state={state}
          onStateChange={(k, v) => changes.push([k, v])}
          onDispatchAction={() => {}}
        />
      );
    }
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Host />);
    });
    const find = (id: string): ReactTestInstance => r.root.find((n) => typeof n.type === 'string' && n.props.testID === id);
    expect(find('pte-input-n.t').props.value).toBe('first');
    expect(find('pte-slider-n.s').props.accessibilityValue.now).toBe(2);
    act(() => setExternal({ t: 'second', s: 7 }));
    expect(find('pte-input-n.t').props.value).toBe('second');
    expect(find('pte-slider-n.s').props.accessibilityValue.now).toBe(7);
    expect(changes).toEqual([]);
  });

  it('the resolved bound value of a read-only field follows host state', () => {
    const ui = uiWith([field('n.t', 'text-input', { readOnly: true })]);
    expect(node(resolve(ui, { t: 'a' }), 'n.t').boundValue).toBe('a');
    expect(node(resolve(ui, { t: 'b' }), 'n.t').boundValue).toBe('b');
  });
});
