// Stage 2 regression tests for the React Native renderer (PTE-AUD-005, -007, -008, -009, -010,
// -021, -027, -028, -029 and the renderer side of -012). Runs on the RN test shim: proves
// component logic only, NOT Android, TalkBack or Hermes behaviour.
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import { createDefaultComponentRegistry, PteComponentProps, resolveColumnCount } from '@postcog/components-react-native';
import { validateUiDefinition } from '@postcog/core';
import { PteDispatchMeta, PteRenderer, PteRendererProps } from '@postcog/renderer-react-native';
import { ComponentNodeSpec, JsonPrimitive, PostCogUiDefinition } from '@postcog/schemas';
import { hosted, standalone, uiWith } from '../audit/helpers';
import { setTestWindowDimensions } from '../helpers/react-native-test-shim';

type State = Record<string, JsonPrimitive | JsonPrimitive[]>;
type Dispatched = { actionId: string; source: string; meta: PteDispatchMeta };

function Harness(props: {
  ui: PostCogUiDefinition;
  initial?: State;
  dispatched?: Dispatched[];
  extra?: Partial<PteRendererProps>;
}) {
  const [state, setState] = useState<State>(props.initial ?? {});
  return (
    <PteRenderer
      ui={props.ui}
      hostContext={standalone()}
      state={state}
      onStateChange={(k, v) => setState((prev) => ({ ...prev, [k]: v }))}
      onDispatchAction={(binding, source, _tree, meta) => props.dispatched?.push({ actionId: binding.actionId, source, meta })}
      {...props.extra}
    />
  );
}

function mount(element: React.ReactElement): TestRenderer.ReactTestRenderer {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(element);
  });
  return r;
}

// Host elements only: the shim passes testID through composite components as well.
const allByTestId = (r: TestRenderer.ReactTestRenderer, id: string) =>
  r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const byTestId = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findByProps({ testID: id });

describe('numeric draft text (PTE-AUD-005)', () => {
  const ui = uiWith([{ id: 'n.n', type: 'numeric-input', field: { stateKey: 'num' } }]);

  it('keeps intermediate text while committing complete numbers', () => {
    const r = mount(<Harness ui={ui} />);
    const input = () => byTestId(r, 'pte-input-n.n');
    for (const text of ['-', '-0', '-0.', '-0.5', '1e', '1e3']) {
      act(() => input().props.onChangeText(text));
      expect(input().props.value).toBe(text);
    }
    expect(input().props.keyboardType).toBe('decimal-pad');
  });

  it('replaces the draft when the host changes the value', () => {
    const Host: React.FC = () => {
      const [state, setState] = useState<State>({ num: 1 });
      return (
        <>
          <PteRenderer ui={ui} hostContext={standalone()} state={state} onStateChange={(k, v) => setState((p) => ({ ...p, [k]: v }))} onDispatchAction={() => {}} />
          <button data-testid="reset" onClick={() => setState({ num: 42 })} />
        </>
      );
    };
    const r = mount(<Host />);
    act(() => byTestId(r, 'pte-input-n.n').props.onChangeText('2.'));
    expect(byTestId(r, 'pte-input-n.n').props.value).toBe('2.');
    act(() => r.root.findByProps({ 'data-testid': 'reset' }).props.onClick());
    expect(byTestId(r, 'pte-input-n.n').props.value).toBe('42');
  });
});

describe('sensitive fields (PTE-AUD-008)', () => {
  it('masks shared-input sensitive fields and disables autocorrect and autofill', () => {
    const ui = uiWith([{ id: 'n.k', type: 'multiline-input', field: { stateKey: 'token' } }], {
      inputs: { token: { valueType: 'string', sensitive: true } },
    } as Partial<PostCogUiDefinition>);
    const input = byTestId(mount(<Harness ui={ui} />), 'pte-input-n.k');
    expect(input.props.secureTextEntry).toBe(true);
    expect(input.props.autoCorrect).toBe(false);
    expect(input.props.autoComplete).toBe('off');
    // A secure field is never multiline.
    expect(input.props.multiline).toBe(false);
  });
});

describe('confirmation step (PTE-AUD-007)', () => {
  const ui = uiWith([
    { id: 'n.del', type: 'button', props: { label: 'Delete' }, action: { actionId: 'lib.delete', confirmationRequired: { title: 'Delete?', message: 'Cannot be undone.', confirmLabel: 'Delete' } } },
    { id: 'n.go', type: 'button', props: { label: 'Go' }, action: { actionId: 'lib.go' } },
  ]);

  it('shows an inline confirmation and dispatches with confirmed:true only after Confirm', () => {
    const dispatched: Dispatched[] = [];
    const r = mount(<Harness ui={ui} dispatched={dispatched} />);
    act(() => byTestId(r, 'pte-button-n.del').props.onPress());
    expect(dispatched).toEqual([]);
    expect(byTestId(r, 'pte-confirmation-confirm').props.accessibilityLabel).toBe('Delete');
    act(() => byTestId(r, 'pte-confirmation-cancel').props.onPress());
    expect(r.root.findAllByProps({ testID: 'pte-confirmation' })).toHaveLength(0);
    expect(dispatched).toEqual([]);

    act(() => byTestId(r, 'pte-button-n.del').props.onPress());
    act(() => byTestId(r, 'pte-confirmation-confirm').props.onPress());
    expect(dispatched).toEqual([{ actionId: 'lib.delete', source: 'n.del', meta: { confirmed: true } }]);

    act(() => byTestId(r, 'pte-button-n.go').props.onPress());
    expect(dispatched[1]).toEqual({ actionId: 'lib.go', source: 'n.go', meta: { confirmed: false } });
  });

  it('uses the host confirmation dialog when supplied', async () => {
    const dispatched: Dispatched[] = [];
    const answers = [false, true];
    const asked: string[] = [];
    const r = mount(
      <Harness
        ui={ui}
        dispatched={dispatched}
        extra={{ onConfirmAction: (req) => { asked.push(req.title); return answers.shift() ?? false; } }}
      />
    );
    await act(async () => byTestId(r, 'pte-button-n.del').props.onPress());
    await act(async () => byTestId(r, 'pte-button-n.del').props.onPress());
    expect(asked).toEqual(['Delete?', 'Delete?']);
    expect(dispatched).toEqual([{ actionId: 'lib.delete', source: 'n.del', meta: { confirmed: true } }]);
  });
});

describe('render isolation (PTE-AUD-009)', () => {
  it('re-renders only the edited field when the host rebuilds props every render', () => {
    const counts = new Map<string, number>();
    const registry = createDefaultComponentRegistry();
    const base = createDefaultComponentRegistry();
    for (const type of ['text-input', 'text', 'section']) {
      const Inner = base.get(type)!;
      registry.register(type, (p: PteComponentProps) => {
        counts.set(p.node.spec.id, (counts.get(p.node.spec.id) ?? 0) + 1);
        return <Inner {...p} />;
      }, { allowBuiltInOverride: true });
    }
    const children: ComponentNodeSpec[] = [
      { id: 'n.a', type: 'text-input', field: { stateKey: 'a' } },
      { id: 'n.s', type: 'section', props: { label: 'S' }, children: [{ id: 'n.b', type: 'text-input', field: { stateKey: 'b' } }, { id: 'n.t', type: 'text', props: { text: 'x' } }] },
    ];
    const Host: React.FC = () => {
      const [state, setState] = useState<State>({});
      // New ui and hostContext objects on every render, as many hosts do.
      return <PteRenderer ui={uiWith(children)} hostContext={standalone()} state={state} componentRegistry={registry} onStateChange={(k, v) => setState((p) => ({ ...p, [k]: v }))} onDispatchAction={() => {}} />;
    };
    const r = mount(<Host />);
    counts.clear();
    act(() => byTestId(r, 'pte-input-n.b').props.onChangeText('h'));
    act(() => byTestId(r, 'pte-input-n.b').props.onChangeText('hi'));
    expect(counts.get('n.a')).toBeUndefined();
    expect(counts.get('n.t')).toBeUndefined();
    expect(counts.get('n.b')).toBe(2);
    expect(byTestId(r, 'pte-input-n.b').props.value).toBe('hi');
  });
});

describe('controlled state survives presentation changes', () => {
  it('keeps the TextInput instance and draft across theme, language and mode changes', () => {
    const ui = uiWith([{ id: 'n.p', type: 'text-input', props: { label: 'Prompt', labelKey: 'p' }, field: { stateKey: 'prompt' } }], {
      strings: { en: { p: 'Prompt' }, it: { p: 'Richiesta' } },
    } as Partial<PostCogUiDefinition>);
    const Host: React.FC = () => {
      const [lang, setLang] = useState('en');
      const [appearance, setAppearance] = useState<'light' | 'dark'>('light');
      const [mode, setMode] = useState<'standard' | 'advanced'>('standard');
      const [state, setState] = useState<State>({ prompt: 'draft' });
      const host = standalone();
      host.appearance = appearance;
      return (
        <>
          <PteRenderer
            ui={ui}
            hostContext={host}
            localization={{ language: lang }}
            userCustomization={{ schemaVersion: '1.1.0', profileId: 'profile.a', global: { presentationMode: mode } }}
            state={state}
            onStateChange={(k, v) => setState((p) => ({ ...p, [k]: v }))}
            onDispatchAction={() => {}}
          />
          <button data-testid="all" onClick={() => { setLang('it'); setAppearance('dark'); setMode('advanced'); }} />
        </>
      );
    };
    const r = mount(<Host />);
    const before = byTestId(r, 'pte-input-n.p');
    act(() => r.root.findByProps({ 'data-testid': 'all' }).props.onClick());
    const after = byTestId(r, 'pte-input-n.p');
    expect(after).toBe(before);
    expect(after.props.value).toBe('draft');
    expect(after.props.accessibilityLabel).toBe('Richiesta');
  });
});

describe('scrolling, keyboard and insets (PTE-AUD-010)', () => {
  const ui: PostCogUiDefinition = uiWith([
    { id: 'n.inner', type: 'screen', children: [{ id: 'n.p', type: 'text-input', field: { stateKey: 'p' } }] },
  ]);

  it('owns one content ScrollView, beside the header and never nested, that keeps taps while the keyboard is open', () => {
    const r = mount(<Harness ui={ui} />);
    const isScroll = (n: TestRenderer.ReactTestInstance) => (n.type as unknown) === 'RNScrollView';
    const scrolls = r.root.findAll(isScroll);
    expect(scrolls.map((n) => n.props.testID)).toEqual(['pte-shell-header', 'pte-screen-s.main']);
    for (const scroll of scrolls) {
      expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
      expect(scroll.findAll(isScroll, { deep: true })).toHaveLength(1); // itself only
    }
  });

  it('renders no ScrollView when the host owns scrolling, and applies host insets', () => {
    const r = mount(<Harness ui={ui} extra={{ scrollMode: 'host', contentInsets: { bottom: 24 } }} />);
    expect(r.root.findAll((n) => (n.type as unknown) === 'RNScrollView')).toHaveLength(0);
    expect(r.root.findAll((n) => n.props.style?.paddingBottom === 24).length).toBeGreaterThan(0);
  });
});

describe('accessibility (PTE-AUD-021, -027, -028)', () => {
  it('adjusts the slider with TalkBack increment and decrement actions', () => {
    const ui = uiWith([{ id: 'n.s', type: 'slider', field: { stateKey: 't', min: 0, max: 1, step: 0.25 } }]);
    const r = mount(<Harness ui={ui} initial={{ t: 0.5 }} />);
    const slider = () => byTestId(r, 'pte-slider-n.s');
    expect(slider().props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['increment', 'decrement']);
    act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(slider().props.accessibilityValue.now).toBe(0.75);
    act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(slider().props.accessibilityValue.now).toBe(0.25);
  });

  it('marks radios with checked and stacks long option lists vertically', () => {
    const options = ['a', 'b', 'c', 'd', 'e'].map((v) => ({ value: v, label: v.toUpperCase() }));
    const ui = uiWith([{ id: 'n.sel', type: 'select', field: { stateKey: 's', options } }]);
    const r = mount(<Harness ui={ui} initial={{ s: 'b' }} />);
    expect(byTestId(r, 'pte-select-opt-n.sel-b').props.accessibilityState).toEqual({ checked: true, disabled: false });
    const group = r.root.find((n) => n.props.accessibilityRole === 'radiogroup');
    expect(group.props.style.flexDirection).toBe('column');
  });

  it('announces a collapsible panel once, through its state', () => {
    const ui = uiWith([{ id: 'n.pan', type: 'collapsible-panel', props: { label: 'More' }, children: [] }]);
    const toggle = byTestId(mount(<Harness ui={ui} />), 'pte-panel-toggle-n.pan');
    expect(toggle.props.accessibilityLabel).toBe('More');
    expect(toggle.props.accessibilityState).toEqual({ expanded: true });
  });
});

describe('failures and unsupported content (PTE-AUD-029, -001)', () => {
  it('never shows the component error text and reports it to the host', () => {
    const registry = createDefaultComponentRegistry();
    registry.register('test:boom', () => {
      throw new Error('secret-internal-detail');
    });
    const reported: string[] = [];
    const ui = uiWith([{ id: 'n.boom', type: 'test:boom' }]);
    const r = mount(<Harness ui={ui} extra={{ componentRegistry: registry, onComponentError: (e, info) => reported.push(`${info.nodeId}:${(e as Error).message}`) }} />);
    expect(allByTestId(r, 'pte-error-fallback-n.boom')).toHaveLength(1);
    expect(JSON.stringify(r.toJSON())).not.toContain('secret-internal-detail');
    expect(reported).toEqual(['n.boom:secret-internal-detail']);
  });

  it('renders a degraded required control from a newer minor as unavailable, with a blocking banner', () => {
    const newer = {
      ...uiWith([
        { id: 'n.go', type: 'button', required: true, props: { label: 'Go' }, action: { actionId: 'x.go', futureSemantics: true } as never },
      ] as ComponentNodeSpec[]),
      schemaVersion: '1.9.0',
    };
    const validated = validateUiDefinition(newer);
    expect(validated.valid).toBe(true);
    const r = mount(<Harness ui={validated.value!} />);
    expect(allByTestId(r, 'pte-button-n.go')).toHaveLength(0);
    expect(allByTestId(r, 'pte-unknown-n.go')[0].props.accessibilityState).toEqual({ disabled: true });
    expect(allByTestId(r, 'pte-banner-degraded')).toHaveLength(1);
  });

  it('shows an unavailable banner when root capabilities are missing', () => {
    const ui = uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }], { requiredCapabilities: ['cap.audio'] } as Partial<PostCogUiDefinition>);
    expect(allByTestId(mount(<Harness ui={ui} />), 'pte-banner-unavailable')).toHaveLength(1);
  });
});

describe('responsive columns (PTE-AUD-012)', () => {
  it('uses one column on narrow phones unless the definition asks otherwise', () => {
    expect(resolveColumnCount({ regular: 2, expanded: 3 }, 360)).toBe(1);
    expect(resolveColumnCount({ regular: 2, expanded: 3 }, 700)).toBe(2);
    expect(resolveColumnCount({ regular: 2, expanded: 3 }, 1200)).toBe(3);
    expect(resolveColumnCount({ regular: 2 }, 1200)).toBe(2);
    expect(resolveColumnCount(undefined, 1200)).toBe(1);
  });

  it('lays out a column grid on wide screens and a single column on a narrow display', () => {
    const ui = uiWith([
      { id: 'n.grid', type: 'vstack', responsive: { columns: { regular: 2 } }, children: [
        { id: 'n.a', type: 'text', props: { text: 'a' } },
        { id: 'n.b', type: 'text', props: { text: 'b' } },
      ] },
    ]);
    setTestWindowDimensions(360, 780);
    try {
      expect(mount(<Harness ui={ui} />).root.findAllByProps({ testID: 'pte-grid-n.grid' })).toHaveLength(0);
      setTestWindowDimensions(800, 1280);
      const grid = byTestId(mount(<Harness ui={ui} />), 'pte-grid-n.grid');
      expect(grid.props.style.flexDirection).toBe('row');
    } finally {
      setTestWindowDimensions(1024, 768);
    }
  });
});

describe('host ownership of navigation', () => {
  const ui = {
    ...uiWith([{ id: 'n.t', type: 'text', props: { text: 'main' } }]),
    shell: { id: 'shell', title: 'App', navigationStyle: 'tabs' },
    navigation: { tabs: [{ id: 't.a', label: 'A', screenId: 's.main' }, { id: 't.b', label: 'B', screenId: 's.b', badgeBinding: 'count' }] },
    screens: [
      { id: 's.main', route: '/main', title: 'Main', children: [{ id: 'n.t', type: 'text', props: { text: 'main' } }] },
      { id: 's.b', route: '/b', title: 'B', children: [] },
    ],
  } as PostCogUiDefinition;

  it('renders no shell or tabs in hosted mode', () => {
    const r = mount(<PteRenderer ui={ui} hostContext={hosted()} state={{}} onStateChange={() => {}} onDispatchAction={() => {}} />);
    expect(r.root.findAllByProps({ testID: 'pte-shell-tabs' })).toHaveLength(0);
  });

  it('lets a short shell squeeze and scroll its header, not the content', () => {
    const r = mount(<Harness ui={ui} />);
    const header = allByTestId(r, 'pte-shell-header')[0];
    expect(header.type).toBe('RNScrollView');
    expect(header.props.keyboardShouldPersistTaps).toBe('handled');
    const content = allByTestId(r, 'pte-shell-content')[0];
    expect(content.props.style).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 96 });
    expect(header.props.style.flexGrow).toBe(0);
    expect(header.props.style.flexShrink).toBeGreaterThan(100 * content.props.style.flexShrink);
  });

  it('leaves the header at its full height when the host scrolls', () => {
    const r = mount(<Harness ui={ui} extra={{ scrollMode: 'host' }} />);
    const header = allByTestId(r, 'pte-shell-header')[0];
    expect(header.type).toBe('RNView');
    expect(header.props.style.flexShrink).toBeUndefined();
    expect(allByTestId(r, 'pte-shell-content')[0].props.style).toEqual({ flex: 1 });
  });

  it('routes standalone tab selection to the host when onSelectScreen is supplied, with badges', () => {
    const selected: string[] = [];
    const r = mount(<Harness ui={ui} initial={{ count: 2 }} extra={{ onSelectScreen: (id) => selected.push(id) }} />);
    const tab = byTestId(r, 'pte-shell-tab-t.b');
    expect(tab.props.accessibilityLabel).toBe('B, 2');
    act(() => tab.props.onPress());
    expect(selected).toEqual(['s.b']);
    // The host did not change activeScreenId, so the renderer stays on the main screen.
    expect(allByTestId(r, 'pte-screen-s.main')).toHaveLength(1);
  });
});
