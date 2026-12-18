// Independent audit: React Native renderer behaviour (Phase I) using the existing RN test shim.
// The shim proves component logic only. It is NOT evidence of Android/TalkBack behaviour.
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { createDefaultComponentRegistry, PteComponentProps } from '@postcog/components-react-native';
import { PteRenderer } from '@postcog/renderer-react-native';
import { ComponentNodeSpec, JsonPrimitive } from '@postcog/schemas';
import { standalone, uiWith } from './helpers';

type State = Record<string, JsonPrimitive | JsonPrimitive[]>;

function Harness(props: { children: ComponentNodeSpec[]; initial?: State; onDispatch?: (id: string) => void; registry?: ReturnType<typeof createDefaultComponentRegistry> }) {
  const [state, setState] = useState<State>(props.initial ?? {});
  return (
    <PteRenderer
      ui={uiWith(props.children)}
      hostContext={standalone()}
      state={state}
      componentRegistry={props.registry}
      onStateChange={(k, v) => setState((prev) => ({ ...prev, [k]: v }))}
      onDispatchAction={(binding) => props.onDispatch?.(binding.actionId)}
    />
  );
}

describe('AUD-RND-01 numeric input accepts intermediate decimal text', () => {
  it('lets the user type "0." then "0.5"', () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Harness children={[{ id: 'n.temp', type: 'numeric-input', field: { stateKey: 'temperature' } }]} />);
    });
    const input = () => r.root.findByProps({ testID: 'pte-input-n.temp' });
    act(() => input().props.onChangeText('0.'));
    // Observed: the controlled value collapses to "0", so "." can never be entered.
    expect(input().props.value).toBe('0.');
  });
});

describe('AUD-RND-02 sensitive fields are masked', () => {
  it('renders a sensitive text-input with secureTextEntry', () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Harness children={[{ id: 'n.key', type: 'text-input', field: { stateKey: 'apiKey', sensitive: true } }]} />);
    });
    expect(r.root.findByProps({ testID: 'pte-input-n.key' }).props.secureTextEntry).toBe(true);
  });
});

describe('AUD-RND-03 actions with confirmationRequired are not dispatched on first press', () => {
  it('does not dispatch a destructive action without a confirmation step', () => {
    const dispatched: string[] = [];
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(
        <Harness
          onDispatch={(id) => dispatched.push(id)}
          children={[{ id: 'n.del', type: 'button', props: { label: 'Delete all', variant: 'danger' }, action: { actionId: 'library.deleteAll', confirmationRequired: { title: 'Delete?', message: 'This cannot be undone.' } } }]}
        />
      );
    });
    act(() => r.root.findByProps({ testID: 'pte-button-n.del' }).props.onPress());
    expect(dispatched).toEqual([]);
  });
});

describe('AUD-RND-04 unrelated nodes do not re-render on every keystroke', () => {
  it('does not re-render a static custom component when an unrelated field changes', () => {
    let renders = 0;
    const Counter: React.FC<PteComponentProps> = () => {
      renders += 1;
      return null;
    };
    const registry = createDefaultComponentRegistry();
    registry.register('audit:counter', Counter);
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(
        <Harness registry={registry} children={[{ id: 'n.c', type: 'audit:counter' }, { id: 'n.p', type: 'text-input', field: { stateKey: 'prompt' } }]} />
      );
    });
    const before = renders;
    act(() => r.root.findByProps({ testID: 'pte-input-n.p' }).props.onChangeText('a'));
    act(() => r.root.findByProps({ testID: 'pte-input-n.p' }).props.onChangeText('ab'));
    // Observed: every node re-renders per keystroke (new tree objects + new context value).
    expect(renders - before).toBe(0);
  });
});

describe('AUD-RND-05 native interaction details', () => {
  it('lets taps reach buttons while the soft keyboard is open (keyboardShouldPersistTaps)', () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Harness children={[{ id: 'n.p', type: 'text-input', field: { stateKey: 'prompt' } }]} />);
    });
    const scroll = r.root.findByProps({ testID: 'pte-screen-s.main' });
    expect(['handled', 'always']).toContain(scroll.props.keyboardShouldPersistTaps);
  });

  it('exposes increment/decrement accessibility actions on the adjustable slider', () => {
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Harness children={[{ id: 'n.s', type: 'slider', field: { stateKey: 't', min: 0, max: 1, step: 0.1 } }]} />);
    });
    const slider = r.root.findByProps({ testID: 'pte-slider-n.s' });
    expect(slider.props.accessibilityRole).toBe('adjustable');
    expect(typeof slider.props.onAccessibilityAction).toBe('function');
  });
});

describe('AUD-RND-06 positive: stable identity across theme and density changes', () => {
  it('keeps the same TextInput instance (not remounted) when user density changes', () => {
    const Host: React.FC = () => {
      const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
      const [state, setState] = useState<State>({ prompt: 'draft' });
      return (
        <>
          <PteRenderer
            ui={uiWith([{ id: 'n.p', type: 'text-input', field: { stateKey: 'prompt' } }])}
            hostContext={standalone()}
            userCustomization={{ schemaVersion: '1.0.0', profileId: 'profile.a', global: { density } }}
            state={state}
            onStateChange={(k, v) => setState((prev) => ({ ...prev, [k]: v }))}
            onDispatchAction={() => {}}
          />
          <button data-testid="dense" onClick={() => setDensity('compact')} />
        </>
      );
    };
    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Host />);
    });
    const before = r.root.findByProps({ testID: 'pte-input-n.p' });
    act(() => r.root.findByProps({ 'data-testid': 'dense' }).props.onClick());
    const after = r.root.findByProps({ testID: 'pte-input-n.p' });
    expect(after).toBe(before);
    expect(after.props.value).toBe('draft');
  });
});
