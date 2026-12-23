// Host behaviour of the Android harness after the S1 remediation (R1 to R6).
import React from 'react';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateUiDefinition } from '@postcog/core';
import App from '../../harness/android-expo/src/App';
import { createBackDispatcher } from '../../harness/android-expo/src/host/back';
import { buttonOffset, draggedPosition } from '../../harness/android-expo/src/host/menu';
import { useHostActions } from '../../harness/android-expo/src/host/dispatch';
import {
  checksDefinition,
  newerMinorDefinition,
  throwingDefinition,
  unavailableDefinition,
} from '../../harness/android-expo/src/measurement/definitions';
import { createStandaloneHostContext, resolvePresentationTree } from '@postcog/core';
import { setTestWindowDimensions } from '../helpers/react-native-test-shim';
import { emitTestKeyboard, pressTestBack, testAlerts, testBackListenerCount } from '../helpers/harness-native-shims';

let app: TestRenderer.ReactTestRenderer;
let logs: string[];

beforeEach(() => {
  logs = [];
  testAlerts.length = 0;
  vi.spyOn(console, 'log').mockImplementation((line: string) => void logs.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // React reports the deliberate render failure
  act(() => {
    app = TestRenderer.create(<App />);
  });
});
afterEach(() => {
  act(() => app.unmount());
  vi.restoreAllMocks();
});

const all = (id: string) => app.root.findAll((n) => typeof n.type === 'string' && n.props.testID === id);
const byId = (id: string): ReactTestInstance => {
  const found = all(id);
  expect(found, id).toHaveLength(1);
  return found[0];
};
const text = (n: ReactTestInstance): string => n.children.map((c) => (typeof c === 'string' ? c : text(c))).join('');
const buttonByText = (label: string | RegExp) =>
  app.root.findAll((n) => (n.type as unknown) === 'RNPressable' && (typeof label === 'string' ? text(n) === label : label.test(text(n))))[0];
const press = async (n: ReactTestInstance) => {
  await act(async () => {
    n.props.onPress();
  });
};
const openMenu = async () => {
  if (all('harness-menu').length === 0) await press(byId('harness-menu-button'));
};
const closeMenu = async () => {
  if (all('harness-menu').length > 0) await press(byId('harness-menu-scrim'));
};
/** Uses a control in the menu, then closes it, as a tester would. */
const pressInMenu = async (find: () => ReactTestInstance) => {
  await openMenu();
  await press(find());
  await closeMenu();
};
const open = (key: string) => pressInMenu(() => byId(`nav-${key}`));
const currentScreen = async (): Promise<string> => {
  await openMenu();
  const selected = app.root.findAll((n) => (n.type as unknown) === 'RNPressable' && /^nav-/.test(String(n.props.testID)) && n.props.accessibilityState.selected);
  const name = selected.map((n) => String(n.props.testID).slice(4)).join();
  await closeMenu();
  return name;
};
const type = (id: string, value: string) => act(() => byId(`pte-input-${id}`).props.onChangeText(value));
const button = (id: string) => app.root.findAll((n) => (n.type as unknown) === 'RNPressable' && String(n.props.testID ?? '').endsWith(id))[0];
const dispatched = () => logs.filter((l) => l.includes(' dispatched '));

describe('fixtures', () => {
  it('are valid definitions', () => {
    for (const ui of [checksDefinition(), unavailableDefinition(), throwingDefinition()]) {
      const result = validateUiDefinition(JSON.stringify(ui));
      expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
    }
    expect(validateUiDefinition(newerMinorDefinition()).valid).toBe(true);
  });
});

describe('layout (H-1, H-4, keyboard, insets)', () => {
  it('button rows and logs never take flexible height', async () => {
    await open('workload');
    const rows = app.root.findAll((n) => (n.type as unknown) === 'RNScrollView' && n.props.horizontal === true);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.props.style).toMatchObject({ flexGrow: 0, flexShrink: 0 });
  });

  it('module screens have no fixed harness rows, notes or logs', async () => {
    for (const key of ['standalone', 'hosted', 'degraded', 'localization', 'slider', 'checks', 'narrow']) {
      await open(key);
      expect(app.root.findAll((n) => (n.type as unknown) === 'RNScrollView' && n.props.horizontal === true), key).toHaveLength(0);
      expect(app.root.findAll((n) => (n.type as unknown) === 'RNPressable' && /^(nav|checks)-/.test(String(n.props.testID))), key).toHaveLength(0);
    }
    await open('checks');
    await press(button('ck.submit'));
    expect(all('checks-log')).toHaveLength(0);
    await openMenu();
    expect(text(byId('checks-log'))).toContain('refused harness.submit');
  });

  it('avoids the keyboard once, at the window root', async () => {
    for (const key of ['standalone', 'hosted', 'narrow', 'checks']) {
      if (key !== 'standalone') await open(key);
      const views = app.root.findAll((n) => (n.type as unknown) === 'RNKeyboardAvoidingView');
      expect(views).toHaveLength(1);
      expect(views[0].props.behavior).toBe('padding');
      expect(views[0].parent?.parent?.type).toBe('RNSafeAreaProvider');
    }
  });

  it('pads the narrow module for the navigation bar, except while the keyboard covers it', async () => {
    await open('narrow');
    const padded = () => app.root.findAll((n) => (n.type as unknown) === 'RNView' && n.props.style?.paddingBottom === 24).length;
    expect(padded()).toBe(1);
    act(() => emitTestKeyboard('keyboardDidShow'));
    expect(padded()).toBe(0);
    act(() => emitTestKeyboard('keyboardDidHide'));
    expect(padded()).toBe(1);
  });
});

describe('harness menu', () => {
  const touch = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY } });
  const layout = (width: number, height: number) =>
    act(() => byId('harness-menu-layer').props.onLayout({ nativeEvent: { layout: { width, height } } }));
  const offset = () => {
    const { left, top } = Object.assign({}, ...byId('harness-menu-handle').props.style);
    return { left, top };
  };

  it('keeps the button inside the area above the keyboard, at any size', () => {
    for (const area of [{ width: 363, height: 750 }, { width: 750, height: 320 }, { width: 750, height: 82 }, { width: 40, height: 40 }]) {
      for (const position of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0.6 }]) {
        const { left, top } = buttonOffset(position, area);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThanOrEqual(0);
        if (area.width > 64) expect(left + 48).toBeLessThanOrEqual(area.width);
        if (area.height > 64) expect(top + 48).toBeLessThanOrEqual(area.height);
      }
    }
    expect(draggedPosition({ x: 0.5, y: 0.5 }, 9999, -9999, { width: 400, height: 800 })).toEqual({ x: 1, y: 0 });
    expect(draggedPosition({ x: 0.5, y: 0.5 }, 10, 10, { width: 40, height: 40 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('moves with a drag, ignores small movement, and follows the keyboard', () => {
    layout(400, 800);
    const start = offset();
    const handle = () => byId('harness-menu-handle').props;
    act(() => handle().onTouchStart(touch(380, 500)));
    expect(handle().onMoveShouldSetResponderCapture(touch(384, 503))).toBe(false);
    expect(handle().onMoveShouldSetResponderCapture(touch(330, 400))).toBe(true);
    act(() => handle().onResponderGrant(touch(330, 400)));
    act(() => handle().onResponderMove(touch(180, 300)));
    act(() => handle().onResponderRelease(touch(180, 300)));
    expect(offset().left).toBeCloseTo(start.left - 200);
    expect(offset().top).toBeCloseTo(start.top - 200);
    expect(all('harness-menu')).toHaveLength(0);
    layout(400, 82);
    expect(offset().top + 48).toBeLessThanOrEqual(82);
  });

  it('sets the transparency of the button from 0 to 90 percent', async () => {
    const opacity = () => Object.assign({}, ...byId('harness-menu-handle').props.style).opacity;
    expect(opacity()).toBeCloseTo(0.6);
    await openMenu();
    const track = () => byId('harness-menu-transparency-track').props;
    const at = (locationX: number, pageX: number) => ({ nativeEvent: { locationX, pageX } });
    const measure = () => act(() => track().onLayout({ nativeEvent: { layout: { width: 180 } } }));
    measure();
    act(() => void track().onResponderGrant(at(90, 200)));
    expect(text(byId('harness-menu-transparency-value'))).toBe('Transparency: 45%');
    // On native, locationX is relative to the touched view, so moves use pageX.
    act(() => track().onResponderMove(at(0, 9999)));
    expect(text(byId('harness-menu-transparency-value'))).toBe('Transparency: 90%');
    expect(byId('harness-menu-transparency-inc').props.disabled).toBe(true);
    await closeMenu();
    expect(opacity()).toBeCloseTo(0.1);
    await openMenu();
    measure();
    act(() => void track().onResponderGrant(at(-50, 0)));
    expect(byId('harness-menu-transparency-dec').props.disabled).toBe(true);
    await press(byId('harness-menu-transparency-inc'));
    await closeMenu();
    expect(opacity()).toBeCloseTo(0.95);
  });

  it('stays open while settings change, and closes on Back before anything else', async () => {
    await open('hosted');
    await openMenu();
    await press(buttonByText(/^Theme: /));
    expect(all('harness-menu')).toHaveLength(1);
    let handled = false;
    act(() => { handled = pressTestBack(); });
    expect(handled).toBe(true);
    expect(all('harness-menu')).toHaveLength(0);
    expect(logs.some((l) => l.includes('back:'))).toBe(false);
  });

  it('shows only the active screen\'s controls', async () => {
    await open('checks');
    await open('slider');
    await openMenu();
    expect(all('checks-form')).toHaveLength(0);
    await open('standalone');
    await openMenu();
    expect(text(byId('harness-menu'))).not.toContain('This screen');
  });

  it('hides the error summary only in landscape while typing', async () => {
    await open('checks');
    await press(button('ck.submit'));
    byId('host-validation-summary');
    act(() => emitTestKeyboard('keyboardDidShow'));
    byId('host-validation-summary');
    act(() => emitTestKeyboard('keyboardDidHide'));
    setTestWindowDimensions(900, 400);
    try {
      act(() => emitTestKeyboard('keyboardDidShow'));
      expect(all('host-validation-summary')).toHaveLength(0);
      act(() => emitTestKeyboard('keyboardDidHide'));
      byId('host-validation-summary');
    } finally {
      setTestWindowDimensions(800, 900);
    }
  });
});

describe('Back (H-3)', () => {
  it('asks the newest interceptor first and stops at the first that handles Back', () => {
    const calls: string[] = [];
    const back = createBackDispatcher();
    back.register(() => { calls.push('a'); return true; });
    const off = back.register(() => { calls.push('b'); return false; });
    expect(back.dispatch()).toBe(true);
    off();
    back.dispatch();
    expect(calls).toEqual(['b', 'a', 'a']);
  });

  it('closes the hosted module before leaving the screen, with a single native listener', async () => {
    const back = () => { let handled = false; act(() => { handled = pressTestBack(); }); return handled; };
    expect(testBackListenerCount()).toBe(1);
    expect(back()).toBe(false);
    await open('slider');
    await open('hosted');
    expect(testBackListenerCount()).toBe(1);
    await pressInMenu(() => buttonByText('Style Presets'));
    expect(all('pte-screen-screen.compose')).toHaveLength(0);
    expect(back()).toBe(true);
    expect(all('pte-screen-screen.compose')).toHaveLength(1);
    expect(back()).toBe(true);
    expect(logs.at(-1)).toContain('back: closed module');
    expect(await currentScreen()).toBe('hosted');
    expect(back()).toBe(true);
    expect(await currentScreen()).toBe('slider');
    expect(back()).toBe(true);
    expect(await currentScreen()).toBe('standalone');
    expect(back()).toBe(false);
  });
});

describe('validation (H-5)', () => {
  it('shows an out-of-range duration on Standalone and clears it on edit', async () => {
    if (all('pte-input-music.duration').length === 0) await press(byId('pte-panel-toggle-panel.advanced-generation'));
    type('music.duration', '500');
    await press(button('music.generate-btn'));
    expect(dispatched()).toEqual([]);
    expect(text(byId('pte-error-music.duration'))).toMatch(/Duration/);
    expect(text(byId('host-validation-summary'))).toMatch(/Duration/);
    type('music.duration', '45');
    expect(all('pte-error-music.duration')).toHaveLength(0);
    await press(button('music.generate-btn'));
    expect(dispatched()).toHaveLength(1);
  });

  it('reveals collapsed and level-hidden invalid fields, and keeps them while they are corrected', async () => {
    await open('checks');
    expect(all('pte-input-ck.limit')).toHaveLength(0);
    expect(all('pte-input-ck.ticket')).toHaveLength(0);
    await press(button('ck.submit'));
    expect(dispatched()).toEqual([]);
    byId('pte-error-ck.name');
    byId('pte-error-ck.limit');
    byId('pte-error-ck.ticket');
    type('ck.name', 'n');
    type('ck.limit', '3');
    type('ck.ticket', 't');
    byId('pte-input-ck.limit');
    byId('pte-input-ck.ticket');
    expect(all('host-validation-summary')).toHaveLength(0);
    await press(button('ck.submit'));
    expect(dispatched()).toHaveLength(1);
  });
});

describe('confirmation', () => {
  it('inline: cancel dispatches nothing, confirm dispatches once', async () => {
    await open('checks');
    await press(button('ck.delete'));
    expect(dispatched()).toEqual([]);
    await press(byId('pte-confirmation-cancel'));
    expect(dispatched()).toEqual([]);
    await press(button('ck.delete'));
    await press(byId('pte-confirmation-confirm'));
    expect(dispatched()).toHaveLength(1);
  });

  it('host dialog: cancel and dismissal dispatch nothing', async () => {
    await open('checks');
    await pressInMenu(() => byId('checks-confirm-mode'));
    await press(button('ck.delete'));
    await act(async () => testAlerts[0].buttons[0].onPress?.());
    await press(button('ck.delete'));
    await act(async () => testAlerts[1].options?.onDismiss?.());
    expect(dispatched()).toEqual([]);
    await press(button('ck.delete'));
    await act(async () => testAlerts[2].buttons[1].onPress?.());
    expect(dispatched()).toHaveLength(1);
  });

  it('confirming does not skip validation', async () => {
    await open('checks');
    await press(button('ck.publish'));
    await press(byId('pte-confirmation-confirm'));
    expect(dispatched()).toEqual([]);
    byId('pte-error-ck.name');
  });

  it('fails closed when a component dispatches without the confirmation step', async () => {
    const ui = checksDefinition();
    const hostContext = createStandaloneHostContext({ profileId: 'p' });
    const handler = vi.fn();
    const lines: string[] = [];
    let actions!: ReturnType<typeof useHostActions>;
    const Probe = () => {
      actions = useHostActions({ ui, hostContext, state: {}, onStateChange: () => {}, handlers: { 'harness.delete': handler }, log: (l) => lines.push(l) });
      return null;
    };
    act(() => void TestRenderer.create(<Probe />));
    const tree = resolvePresentationTree({ ui, hostContext, state: {} });
    // The caller drops the requirement from its own binding; the declared binding still decides.
    await act(async () => actions.rendererProps.onDispatchAction({ actionId: 'harness.delete' }, 'ck.delete', tree, { confirmed: false }));
    expect(handler).not.toHaveBeenCalled();
    expect(lines[0]).toContain('CONFIRMATION_REQUIRED');
  });
});

describe('drafts', () => {
  it('survive theme, density and presentation-level changes on Hosted', async () => {
    await open('hosted');
    // The advanced-only field is inside this panel.
    if (all('pte-input-music.duration').length === 0) await press(byId('pte-panel-toggle-panel.advanced-generation'));
    const field = app.root.findAll((n) => (n.type as unknown) === 'RNTextInput' && n.props.keyboardType === 'default')[0];
    const id = String(field.props.testID);
    act(() => field.props.onChangeText('my draft'));
    const inputs = () => app.root.findAll((n) => (n.type as unknown) === 'RNTextInput').length;
    const before = inputs();
    await pressInMenu(() => buttonByText(/^Theme: /));
    await pressInMenu(() => buttonByText(/^Density: /));
    await pressInMenu(() => buttonByText('Level: standard'));
    expect(byId(id).props.value).toBe('my draft');
    expect(inputs()).toBeGreaterThan(before);
    await pressInMenu(() => buttonByText('Level: advanced'));
    expect(byId(id).props.value).toBe('my draft');
    expect(inputs()).toBe(before);
  });
});

describe('states (H-2)', () => {
  it('masks the sensitive field and never logs its value', async () => {
    await open('checks');
    expect(byId('pte-input-ck.code').props.secureTextEntry).toBe(true);
    type('ck.code', 'made-up-secret');
    await press(button('ck.submit'));
    expect(logs.join(' ')).not.toContain('made-up-secret');
  });

  // PTE-F2: the banner says actions are disabled, but the buttons still render as enabled. Core
  // refuses the dispatch, which is what these tests hold.
  it('shows the unavailable banner and refuses the action', async () => {
    await open('checks');
    await pressInMenu(() => byId('checks-unavailable'));
    byId('pte-banner-unavailable');
    await press(button('un.submit'));
    expect(dispatched()).toEqual([]);
    expect(logs.at(-1)).toContain('refused harness.submit from un.submit: UI_UNAVAILABLE');
  });

  it('contains a throwing component and keeps its neighbours usable', async () => {
    await open('checks');
    await pressInMenu(() => byId('checks-error'));
    expect(logs.some((l) => l.includes('component error in er.throws'))).toBe(true);
    type('er.after', 'still works');
    expect(byId('pte-input-er.after').props.value).toBe('still works');
  });

  it('refuses actions on the degraded screen', async () => {
    await open('degraded');
    byId('pte-banner-degraded');
    await press(button('n.run'));
    expect(dispatched()).toEqual([]);
    expect(logs.at(-1)).toContain('refused harness.run from n.run');
  });
});
