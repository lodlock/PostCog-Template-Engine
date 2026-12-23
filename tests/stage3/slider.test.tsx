// Stage 3A: slider drag (PTE-AUD-021). Runs on the React Native test shim under React 19.3.0
// and (through vitest.react18.config.ts) React 18.3.1.
//
// The shim does not run React Native's responder system, so the driver below calls the View
// responder and touch props in the order React Native's ResponderEventPlugin dispatches them,
// with GestureResponderEvent-shaped events (NativeTouchEvent fields from
// react-native/Libraries/Types/CoreEventTypes.js). The raw View responder props receive only
// the event; there is no PanResponder gestureState, so none is passed. Which element becomes
// responder on a real device, whether a native ScrollView respects the blocking grant, and
// gesture feel are physical-device checks (Stage 3C).
import React, { useState } from 'react';
import TestRenderer, { act, ReactTestInstance } from 'react-test-renderer';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDefaultComponentRegistry,
  decideAxis,
  fractionFromX,
  PteComponentProps,
  quantize,
  SLIDER_AXIS_SLOP,
  SLIDER_TAP_SLOP,
  valueFromX,
} from '@postcog/components-react-native';
import { PteRenderer } from '@postcog/renderer-react-native';
import { ComponentNodeSpec, FieldBindingSpec, JsonPrimitive, PostCogUiDefinition } from '@postcog/schemas';
import { standalone, uiWith } from '../audit/helpers';
import { emitTestAppState, Platform, setTestRTL, testAppStateListenerCount } from '../helpers/react-native-test-shim';

type State = Record<string, JsonPrimitive | JsonPrimitive[]>;

const TRACK_PAGE_X = 100; // the track's left edge on screen
const TRACK_PAGE_Y = 400;
const WIDTH = 200;

afterEach(() => setTestRTL(false));

function sliderUi(field: Partial<FieldBindingSpec> = {}, extra: Partial<ComponentNodeSpec> = {}, others: ComponentNodeSpec[] = []): PostCogUiDefinition {
  return uiWith([
    { id: 'n.s', type: 'slider', field: { stateKey: 'v', min: 0, max: 100, step: 1, ...field }, ...extra },
    ...others,
  ]);
}

interface Recorder {
  commits: Array<[string, unknown]>;
  setExternal?: (patch: State) => void;
}

function Host(props: { ui: PostCogUiDefinition; initial?: State; rec: Recorder; registry?: ReturnType<typeof createDefaultComponentRegistry> }) {
  const [state, setState] = useState<State>(props.initial ?? { v: 0 });
  props.rec.setExternal = (patch) => setState((p) => ({ ...p, ...patch }));
  return (
    <PteRenderer
      ui={props.ui}
      hostContext={standalone()}
      state={state}
      componentRegistry={props.registry}
      onStateChange={(k, v) => {
        props.rec.commits.push([k, v]);
        setState((p) => ({ ...p, [k]: v }));
      }}
      onDispatchAction={() => {}}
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

const host = (r: TestRenderer.ReactTestRenderer, id: string): ReactTestInstance =>
  r.root.find((n) => typeof n.type === 'string' && n.props.testID === id);

/** A GestureResponderEvent-shaped event for a touch at track-relative x (and y offset). */
function touchEvent(x: number, dy = 0) {
  const touch = {
    identifier: 1,
    locationX: x,
    locationY: 24 + dy,
    pageX: TRACK_PAGE_X + x,
    pageY: TRACK_PAGE_Y + dy,
    target: 1,
    timestamp: Date.now(),
  };
  const nativeEvent = { ...touch, changedTouches: [touch], touches: [touch] };
  return { nativeEvent, target: 1, currentTarget: 1, touchHistory: { numberActiveTouches: 1 }, persist: () => {} };
}

/** Drives the track's props in React Native's dispatch order. */
class Gesture {
  granted = false;
  grantResult: unknown = undefined;
  captureAnswers: boolean[] = [];
  constructor(private r: TestRenderer.ReactTestRenderer) {}
  private track = () => host(this.r, 'pte-slider-track-n.s').props;
  start(x: number): this {
    act(() => {
      const e = touchEvent(x);
      expect(this.track().onStartShouldSetResponder(e)).toBe(false);
      this.track().onTouchStart(e);
    });
    return this;
  }
  move(x: number, dy = 0): this {
    act(() => {
      const e = touchEvent(x, dy);
      if (!this.granted) {
        const capture = this.track().onMoveShouldSetResponderCapture(e) || this.track().onMoveShouldSetResponder(e);
        this.captureAnswers.push(capture);
        if (capture) {
          this.granted = true;
          this.grantResult = this.track().onResponderGrant(e);
        }
      }
      if (this.granted) this.track().onResponderMove(e);
      this.track().onTouchMove(e);
    });
    return this;
  }
  end(x: number, dy = 0): void {
    act(() => {
      const e = touchEvent(x, dy);
      if (this.granted) this.track().onResponderRelease(e);
      this.track().onTouchEnd(e);
    });
  }
  /** Another responder asks for the touch; returns whether the slider let it go. */
  requestTermination(): boolean {
    return this.track().onResponderTerminationRequest(touchEvent(0));
  }
  terminate(): void {
    act(() => {
      const e = touchEvent(0);
      if (this.granted) this.track().onResponderTerminate(e);
      this.track().onTouchCancel(e);
    });
  }
}

function setup(ui = sliderUi(), initial?: State, registry?: ReturnType<typeof createDefaultComponentRegistry>) {
  const rec: Recorder = { commits: [] };
  const r = mount(<Host ui={ui} initial={initial} rec={rec} registry={registry} />);
  layout(r, WIDTH);
  return { r, rec, shown: () => host(r, 'pte-slider-n.s').props.accessibilityValue.now as number };
}

function layout(r: TestRenderer.ReactTestRenderer, width: number): void {
  act(() => host(r, 'pte-slider-track-n.s').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height: 48 } } }));
}

describe('slider gesture calculations', () => {
  it('quantizes to min + k * step, clamps, and keeps max reachable', () => {
    expect(quantize(37.4, 0, 100, 1)).toBe(37);
    expect(quantize(37.5, 0, 100, 5)).toBe(40);
    expect(quantize(-5, 0, 100, 1)).toBe(0);
    expect(quantize(150, 0, 100, 1)).toBe(100);
    expect(quantize(9.4, 0, 10, 3)).toBe(9); // stops 0, 3, 6, 9 and max 10
    expect(quantize(9.6, 0, 10, 3)).toBe(10);
    expect(quantize(10, 0, 10, 3)).toBe(10);
  });

  it('handles negative ranges and fractional steps without floating-point residue', () => {
    expect(quantize(0.1, -1, 1, 0.25)).toBe(0);
    expect(quantize(-0.62, -1, 1, 0.25)).toBe(-0.5);
    expect(quantize(0.7, -0.3, 1, 0.1)).toBe(0.7);
    expect(quantize(0.30000000000000004, 0, 1, 0.1)).toBe(0.3);
    expect(quantize(-2.35, -5, -1, 0.5)).toBe(-2.5);
    expect(quantize(1.23456, 0, 2, 0.001)).toBe(1.235);
  });

  it('maps track positions, mirrored in right-to-left layouts, and refuses an unmeasured track', () => {
    expect(fractionFromX(50, 200, false)).toBe(0.25);
    expect(fractionFromX(50, 200, true)).toBe(0.75);
    expect(fractionFromX(-10, 200, false)).toBe(0);
    expect(fractionFromX(50, 0, false)).toBeUndefined();
    expect(valueFromX(100, 200, -1, 1, 0.5, false)).toBe(0);
  });

  it('decides the axis only after the slop, preferring vertical unless clearly horizontal', () => {
    expect(decideAxis(SLIDER_AXIS_SLOP - 1, 0)).toBe('undecided');
    expect(decideAxis(SLIDER_AXIS_SLOP, 0)).toBe('horizontal');
    expect(decideAxis(12, 10)).toBe('vertical');
    expect(decideAxis(-16, 10)).toBe('horizontal');
    expect(decideAxis(2, 9)).toBe('vertical');
  });
});

describe('slider drag on the track', () => {
  it('captures a horizontal drag, blocks the native responder, shows drafts and commits once on release', () => {
    const { r, rec, shown } = setup();
    const g = new Gesture(r).start(20).move(24);
    expect(g.granted).toBe(false); // below the slop
    g.move(30);
    expect(g.granted).toBe(true);
    expect(g.grantResult).toBe(true); // onResponderGrant returning true blocks the native ScrollView
    expect(shown()).toBe(15);
    expect(host(r, 'pte-slider-value-n.s').props.children[0]).toBe(15);
    g.move(100).move(160);
    expect(shown()).toBe(80);
    expect(rec.commits).toEqual([]); // drafts are not committed
    g.end(170);
    expect(rec.commits).toEqual([['v', 85]]);
    expect(shown()).toBe(85);
  });

  it('does not commit when the drag ends at the starting value', () => {
    const { r, rec } = setup(sliderUi(), { v: 50 });
    new Gesture(r).start(100).move(140).move(100).end(100);
    expect(rec.commits).toEqual([]);
  });

  it('lets a vertical movement scroll: never captured, nothing committed, not treated as a tap', () => {
    const { r, rec, shown } = setup(sliderUi(), { v: 10 });
    const g = new Gesture(r).start(60).move(61, 3).move(62, 30).move(70, 80);
    expect(g.granted).toBe(false);
    expect(g.captureAnswers.every((a) => a === false)).toBe(true);
    g.end(70, 80);
    expect(rec.commits).toEqual([]);
    expect(shown()).toBe(10);
  });

  it('a mostly vertical first decision is kept even if the finger later moves sideways', () => {
    const { r, rec } = setup();
    const g = new Gesture(r).start(60).move(62, 20).move(160, 22);
    expect(g.granted).toBe(false);
    g.end(160, 22);
    expect(rec.commits).toEqual([]);
  });

  it('commits the tapped position for a tap within the tap slop', () => {
    const { r, rec } = setup();
    new Gesture(r).start(150).move(153, 2).end(153, 2);
    expect(rec.commits).toEqual([['v', 75]]);
    expect(SLIDER_TAP_SLOP).toBeGreaterThanOrEqual(3);
  });

  it('ignores a tap before the track has been measured', () => {
    const rec: Recorder = { commits: [] };
    const r = mount(<Host ui={sliderUi()} rec={rec} />);
    new Gesture(r).start(150).end(150);
    expect(rec.commits).toEqual([]);
  });

  it('works for negative ranges and fractional steps', () => {
    const { r, rec, shown } = setup(sliderUi({ min: -1, max: 1, step: 0.25 }), { v: 0 });
    new Gesture(r).start(0).end(0);
    expect(rec.commits.at(-1)).toEqual(['v', -1]);
    const g = new Gesture(r).start(0).move(15).move(75);
    expect(shown()).toBe(-0.25);
    g.end(110);
    expect(rec.commits.at(-1)).toEqual(['v', 0]);
    new Gesture(r).start(200).end(200);
    expect(rec.commits.at(-1)).toEqual(['v', 1]);
  });

  it('mirrors positions and drag direction in right-to-left layouts', () => {
    setTestRTL(true);
    const { r, rec, shown } = setup(sliderUi(), { v: 50 });
    new Gesture(r).start(50).end(50);
    expect(rec.commits.at(-1)).toEqual(['v', 75]);
    const g = new Gesture(r).start(100).move(130);
    expect(shown()).toBe(35); // dragging right lowers the value in RTL
    g.end(160);
    expect(rec.commits.at(-1)).toEqual(['v', 20]);
  });

  it('uses the latest track width after a layout change, including during a drag', () => {
    const { r, rec, shown } = setup();
    layout(r, 400);
    new Gesture(r).start(100).end(100);
    expect(rec.commits.at(-1)).toEqual(['v', 25]);
    const g = new Gesture(r).start(100).move(120);
    expect(shown()).toBe(30);
    layout(r, 200); // e.g. rotation while dragging
    g.move(140);
    expect(shown()).toBe(70);
    g.end(140);
    expect(rec.commits.at(-1)).toEqual(['v', 70]);
  });

  it('keeps the drag when the host changes the value, then commits the gesture position', () => {
    const { r, rec, shown } = setup(sliderUi(), { v: 0 });
    const g = new Gesture(r).start(20).move(40);
    expect(shown()).toBe(20);
    act(() => rec.setExternal!({ v: 90 }));
    expect(shown()).toBe(20); // the draft wins while dragging
    g.move(60);
    g.end(60);
    expect(rec.commits).toEqual([['v', 30]]);
  });

  it('shows the latest host value after a drag is terminated', () => {
    const { r, rec, shown } = setup(sliderUi(), { v: 0 });
    const g = new Gesture(r).start(20).move(40);
    act(() => rec.setExternal!({ v: 90 }));
    g.terminate();
    expect(shown()).toBe(90);
    expect(rec.commits).toEqual([]);
  });
});

describe('slider termination and state changes during a drag', () => {
  it('refuses termination requests while dragging and accepts them otherwise', () => {
    const { r } = setup();
    const g = new Gesture(r).start(20).move(40);
    expect(g.requestTermination()).toBe(false);
    g.end(40);
    expect(g.requestTermination()).toBe(true);
  });

  it('restores the value and commits nothing when the gesture is terminated', () => {
    const { r, rec, shown } = setup(sliderUi(), { v: 10 });
    new Gesture(r).start(20).move(40).move(120).terminate();
    expect(shown()).toBe(10);
    expect(rec.commits).toEqual([]);
    // A later release from the same, already cancelled touch does nothing.
    act(() => host(r, 'pte-slider-track-n.s').props.onResponderRelease(touchEvent(150)));
    expect(rec.commits).toEqual([]);
  });

  it('a cancelled touch that was never captured is not a tap', () => {
    const { r, rec } = setup();
    const g = new Gesture(r).start(150);
    g.terminate();
    g.end(150);
    expect(rec.commits).toEqual([]);
  });

  it('aborts the drag when the slider becomes disabled mid-gesture', () => {
    const ui = sliderUi({}, { enabledWhen: { kind: 'falsy', stateKey: 'lock' } } as Partial<ComponentNodeSpec>);
    const { r, rec, shown } = setup(ui, { v: 10, lock: false });
    const g = new Gesture(r).start(20).move(40).move(100);
    expect(shown()).toBe(50);
    act(() => rec.setExternal!({ lock: true }));
    expect(shown()).toBe(10);
    expect(g.requestTermination()).toBe(true);
    g.move(150);
    g.end(150);
    expect(rec.commits).toEqual([]);
    expect(host(r, 'pte-slider-n.s').props.accessibilityState.disabled).toBe(true);
  });

  it('aborts the drag when the definition makes the slider read-only mid-gesture', () => {
    const rec: Recorder = { commits: [] };
    const r = mount(<Host ui={sliderUi()} initial={{ v: 10 }} rec={rec} />);
    layout(r, WIDTH);
    const g = new Gesture(r).start(20).move(40).move(100);
    act(() => r.update(<Host ui={sliderUi({ readOnly: true })} initial={{ v: 10 }} rec={rec} />));
    expect(host(r, 'pte-slider-n.s').props.accessibilityValue.now).toBe(10);
    g.move(150);
    g.end(150);
    expect(rec.commits).toEqual([]);
  });

  it('a read-only slider shows its value but offers no drag, tap, buttons or adjust actions', () => {
    const { r, rec, shown } = setup(sliderUi({ readOnly: true }), { v: 40 });
    expect(shown()).toBe(40);
    expect(host(r, 'pte-slider-n.s').props.accessibilityActions).toEqual([]);
    expect(host(r, 'pte-slider-n.s').props.accessibilityState.disabled).toBe(false);
    expect(host(r, 'pte-slider-inc-n.s').props.disabled).toBe(true);
    expect(host(r, 'pte-slider-dec-n.s').props.disabled).toBe(true);
    const g = new Gesture(r).start(20).move(60);
    expect(g.granted).toBe(false);
    g.end(60);
    new Gesture(r).start(150).end(150);
    act(() => host(r, 'pte-slider-n.s').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(rec.commits).toEqual([]);
  });

  it('read-only also applies to text, toggle and select fields', () => {
    const ui = uiWith([
      { id: 'n.t', type: 'text-input', field: { stateKey: 't', readOnly: true } },
      { id: 'n.g', type: 'toggle', field: { stateKey: 'g', readOnly: true } },
      { id: 'n.o', type: 'select', field: { stateKey: 'o', readOnly: true, options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } },
    ]);
    const rec: Recorder = { commits: [] };
    const r = mount(<Host ui={ui} initial={{ t: 'x', g: false, o: 'a' }} rec={rec} />);
    expect(host(r, 'pte-input-n.t').props.editable).toBe(false);
    expect(host(r, 'pte-switch-n.g').props.disabled).toBe(true);
    expect(host(r, 'pte-select-opt-n.o-b').props.disabled).toBe(true);
    act(() => host(r, 'pte-select-opt-n.o-b').props.onPress());
    expect(rec.commits).toEqual([]);
  });
});

describe('slider accessibility', () => {
  it('outlines the track, so its unfilled part shows on a panel of the same colour', () => {
    const r = mount(<Host ui={sliderUi()} rec={{ commits: [] }} />);
    const bar = r.root.find((n) => typeof n.type === 'string' && n.props.testID === 'pte-slider-fill-n.s').parent!.parent!;
    expect(bar.props.style.borderWidth).toBe(1);
    expect(bar.props.style.borderColor).not.toBe(bar.props.style.backgroundColor);
  });

  it('increment and decrement adjust by one step, snapped to the grid', () => {
    const { r, shown } = setup(sliderUi({ min: -1, max: 1, step: 0.25 }), { v: 0.3 });
    const a11y = (name: string) => act(() => host(r, 'pte-slider-n.s').props.onAccessibilityAction({ nativeEvent: { actionName: name } }));
    a11y('increment');
    expect(shown()).toBe(0.5);
    a11y('decrement');
    a11y('decrement');
    expect(shown()).toBe(0);
    expect(host(r, 'pte-slider-n.s').props.accessibilityValue.text).toBe('0');
  });

  it('an adjust action during a drag cancels the drag and commits one step from the committed value', () => {
    const { r, rec, shown } = setup(sliderUi(), { v: 10 });
    const g = new Gesture(r).start(20).move(40).move(120);
    act(() => host(r, 'pte-slider-n.s').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(shown()).toBe(11);
    g.end(150);
    expect(rec.commits).toEqual([['v', 11]]);
  });

  it('announces the draft value while dragging', () => {
    const { r } = setup(sliderUi({}, { props: { unit: '%' } } as Partial<ComponentNodeSpec>));
    new Gesture(r).start(20).move(40);
    expect(host(r, 'pte-slider-n.s').props.accessibilityValue).toMatchObject({ now: 20, text: '20%' });
  });
});

describe('slider identity and render isolation', () => {
  it('keeps the slider mounted and re-renders only the slider during a drag', () => {
    const renders: Record<string, number> = {};
    let mounts = 0;
    let unmounts = 0;
    const registry = createDefaultComponentRegistry();
    for (const type of ['slider', 'text'] as const) {
      const Inner = registry.get(type)!;
      registry.register(type, (p: PteComponentProps) => {
        renders[p.node.spec.id] = (renders[p.node.spec.id] ?? 0) + 1;
        if (type === 'slider') {
          // eslint-disable-next-line react-hooks/rules-of-hooks
          React.useEffect(() => {
            mounts += 1;
            return () => {
              unmounts += 1;
            };
          }, []);
        }
        return <Inner {...p} />;
      }, { allowBuiltInOverride: true });
    }
    const ui = sliderUi({}, {}, [{ id: 'n.label', type: 'text', props: { text: 'Other' } }]);
    const { r, rec } = setup(ui, { v: 0 }, registry);
    const before = { ...renders };
    const g = new Gesture(r).start(20).move(30).move(31).move(32).move(60).move(100);
    g.end(100);
    expect(rec.commits).toEqual([['v', 50]]);
    expect(renders['n.label']).toBe(before['n.label']); // untouched by the drag
    // grant + 3 distinct draft values (16, 30, 50 … 31/32 round to the same values) + commit
    expect(renders['n.s'] - before['n.s']).toBeLessThanOrEqual(6);
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
  });
});

// S1 finding SL08: opening the notification shade with a second finger takes window focus, but
// Android keeps delivering the first finger and never cancels it.
describe('slider: window focus loss', () => {
  const blur = () => act(() => emitTestAppState('blur'));
  const setup = (initial = 10) => {
    const rec: Recorder = { commits: [] };
    const r = mount(<Host ui={sliderUi()} initial={{ v: initial }} rec={rec} />);
    act(() => host(r, 'pte-slider-track-n.s').props.onLayout({ nativeEvent: { layout: { width: WIDTH } } }));
    const shown = () => String(host(r, 'pte-slider-value-n.s').props.children).replace(/,/g, '');
    return { rec, r, shown };
  };

  it('discards an active drag, and the stale moves and release commit nothing', () => {
    const { rec, r, shown } = setup();
    const before = shown();
    const g = new Gesture(r).start(20).move(60).move(120);
    expect(g.granted).toBe(true);
    expect(shown()).not.toBe(before);
    blur();
    expect(shown()).toBe(before);
    g.move(150);
    expect(shown()).toBe(before);
    g.end(160);
    expect(rec.commits).toEqual([]);
    expect(shown()).toBe(before);
  });

  it('does not turn a finger held across focus loss into a tap', () => {
    const { rec, r } = setup();
    const g = new Gesture(r).start(100);
    blur();
    g.end(100);
    expect(rec.commits).toEqual([]);
  });

  it('commits normal drags and taps after a cancelled gesture', () => {
    const { rec, r } = setup();
    const stale = new Gesture(r).start(20).move(120);
    blur();
    stale.end(120);
    new Gesture(r).start(20).move(60).move(100).end(100);
    new Gesture(r).start(150).end(150);
    expect(rec.commits).toEqual([['v', 50], ['v', 75]]);
  });

  it('ignores the late end of the cancelled finger while a new touch is down', () => {
    const { rec, r } = setup();
    new Gesture(r).start(20);
    blur();
    const track = () => host(r, 'pte-slider-track-n.s').props;
    const second = touchEvent(100);
    second.nativeEvent = { ...second.nativeEvent, identifier: 2 };
    act(() => track().onTouchStart(second));
    act(() => track().onTouchEnd(touchEvent(20)));
    expect(rec.commits).toEqual([]);
    act(() => track().onTouchEnd(second));
    expect(rec.commits).toEqual([['v', 50]]);
  });

  it('does nothing when no gesture is active, and unsubscribes on unmount', () => {
    const baseline = testAppStateListenerCount('blur'); // sliders other tests left mounted
    const { rec, r, shown } = setup();
    const before = shown();
    expect(testAppStateListenerCount('blur')).toBe(baseline + 1);
    blur();
    expect(shown()).toBe(before);
    expect(rec.commits).toEqual([]);
    act(() => r.unmount());
    expect(testAppStateListenerCount('blur')).toBe(baseline);
  });

  it('subscribes only on Android (react-native-web rejects the event)', () => {
    const os = Platform.OS;
    const baseline = testAppStateListenerCount('blur');
    Platform.OS = 'web';
    try {
      setup();
      expect(testAppStateListenerCount('blur')).toBe(baseline);
    } finally {
      Platform.OS = os;
    }
  });
});
