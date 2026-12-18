import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDefaultComponentRegistry,
  PteComponentProps,
} from '@postcog/components-react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { PostCogThemeDefinition, PostCogUiDefinition, PTE_SCHEMA_VERSION } from '@postcog/schemas';
import { setTestWindowDimensions } from './helpers/react-native-test-shim';

afterEach(() => {
  setTestWindowDimensions(800, 900);
});

const kitchenSinkUi: PostCogUiDefinition = {
  schemaVersion: PTE_SCHEMA_VERSION,
  id: 'test.kitchen-sink',
  kind: 'application',
  title: 'Kitchen Sink',
  version: '1.0.0',
  defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
  screens: [
    {
      id: 's.main',
      route: '/main',
      title: 'Main',
      children: [
        {
          id: 'n.tabs',
          type: 'tabs',
          props: { tabItems: [{ id: 't1', label: 'Tab 1', screenId: 's.main' }] },
        },
        { id: 'n.heading', type: 'heading', accessibility: { headingLevel: 1 }, props: { text: 'Heading' } },
        { id: 'n.text', type: 'text', props: { text: 'Body text' } },
        { id: 'n.divider', type: 'divider' },
        { id: 'n.status', type: 'status-indicator', props: { label: 'Status', text: 'Ready', statusTone: 'success' } },
        {
          id: 'n.card',
          type: 'card',
          props: { label: 'Card' },
          children: [
            {
              id: 'n.vstack',
              type: 'vstack',
              children: [
                {
                  id: 'n.hstack',
                  type: 'hstack',
                  responsive: { compactStackDirection: 'vertical' },
                  children: [
                    { id: 'n.input', type: 'text-input', field: { stateKey: 'title', required: true }, props: { label: 'Title' } },
                    { id: 'n.multi', type: 'multiline-input', field: { stateKey: 'notes' }, props: { label: 'Notes' } },
                  ],
                },
                { id: 'n.num', type: 'numeric-input', field: { stateKey: 'count' }, props: { label: 'Count' } },
                { id: 'n.toggle', type: 'toggle', field: { stateKey: 'flag' }, props: { label: 'Flag' } },
                {
                  id: 'n.select',
                  type: 'select',
                  field: {
                    stateKey: 'mode',
                    options: [
                      { value: 'a', label: 'Alpha' },
                      { value: 'b', label: 'Beta' },
                    ],
                  },
                  props: { label: 'Mode' },
                },
                { id: 'n.slider', type: 'slider', field: { stateKey: 'temp', min: 0, max: 1, step: 0.1 }, props: { label: 'Temp' } },
              ],
            },
          ],
        },
        {
          id: 'n.panel',
          type: 'collapsible-panel',
          customization: { defaultCollapsed: true },
          props: { label: 'Collapsed Panel' },
          children: [{ id: 'n.panel-text', type: 'text', props: { text: 'Inside panel' } }],
        },
        { id: 'n.btn', type: 'button', action: { actionId: 'test.run' }, props: { label: 'Run Action' } },
        { id: 'n.unknown', type: 'vendor.unknown:widget' as string },
      ],
    },
  ],
};

describe('React Native Renderer & Components', () => {
  it('renders all 17 built-in primitives, accessibility props, touch targets, and unknown fallback', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <PteRenderer
          ui={kitchenSinkUi}
          hostContext={createStandaloneHostContext({ appearance: 'light' })}
          state={{ title: 'Demo', notes: 'Line 1', count: 5, flag: true, mode: 'a', temp: 0.5 }}
          onStateChange={() => {}}
          onDispatchAction={() => {}}
        />
      );
    });

    const root = renderer.root;
    expect(root.findByProps({ testID: 'pte-heading-n.heading' })).toBeDefined();
    expect(root.findByProps({ testID: 'pte-status-n.status' }).props.accessibilityLiveRegion).toBe('polite');
    const btnNode = root.findByProps({ testID: 'pte-button-n.btn' });
    const btnStyle =
      typeof btnNode.props.style === 'function'
        ? btnNode.props.style({ pressed: false })
        : btnNode.props.style;
    expect(btnStyle.minHeight).toBeGreaterThanOrEqual(48);
    expect(root.findByProps({ testID: 'pte-unknown-n.unknown' })).toBeDefined();

    // Collapsible panel initially collapsed, opens on press
    expect(() => root.findByProps({ testID: 'pte-panel-body-n.panel' })).toThrow();
    act(() => {
      root.findByProps({ testID: 'pte-panel-toggle-n.panel' }).props.onPress();
    });
    expect(root.findByProps({ testID: 'pte-panel-body-n.panel' })).toBeDefined();
  });

  it('catches throwing custom components with PteComponentErrorBoundary', () => {
    const ThrowingWidget: React.FC<PteComponentProps> = () => {
      throw new Error('Synthetic widget failure');
    };
    const registry = createDefaultComponentRegistry();
    registry.register('broken:widget', ThrowingWidget);

    const ui: PostCogUiDefinition = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'test.error-boundary',
      kind: 'module',
      title: 'Error Boundary',
      version: '1.0.0',
      screens: [
        {
          id: 's1',
          route: '/s1',
          title: 'S1',
          children: [{ id: 'w1', type: 'broken:widget' }],
        },
      ],
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <PteRenderer
          ui={ui}
          hostContext={createStandaloneHostContext()}
          state={{}}
          componentRegistry={registry}
          onStateChange={() => {}}
          onDispatchAction={() => {}}
        />
      );
    });

    const fallback = renderer.root.findByProps({ testID: 'pte-error-fallback-w1' });
    expect(fallback).toBeDefined();
  });

  it('adapts hstack direction on compact viewport widths', () => {
    setTestWindowDimensions(360, 800);
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <PteRenderer
          ui={kitchenSinkUi}
          hostContext={createStandaloneHostContext()}
          state={{ title: 'Compact', mode: 'a', temp: 0.5 }}
          onStateChange={() => {}}
          onDispatchAction={() => {}}
        />
      );
    });

    const hstack = renderer.root.findByProps({ testID: 'pte-hstack-n.hstack' });
    expect(hstack.props.style.flexDirection).toBe('column');
  });

  it('preserves controlled input state when theme changes at runtime', () => {
    const darkTheme: PostCogThemeDefinition = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'runtime.dark',
      name: 'Runtime Dark',
      version: '1.0.0',
      appearances: {
        dark: {
          colors: { accent: '#22D3EE', canvas: '#090D16' },
        },
      },
    };

    const Harness: React.FC = () => {
      const [appearance, setAppearance] = useState<'light' | 'dark'>('light');
      const [state, setState] = useState<Record<string, string>>({ title: 'Initial Value' });

      return (
        <>
          <PteRenderer
            ui={kitchenSinkUi}
            hostContext={createStandaloneHostContext({ appearance })}
            hostTheme={appearance === 'dark' ? darkTheme : undefined}
            state={state}
            onStateChange={(k, v) => setState((prev) => ({ ...prev, [k]: String(v) }))}
            onDispatchAction={() => {}}
          />
          <button
            data-testid="switch-theme-btn"
            onClick={() => setAppearance((prev) => (prev === 'light' ? 'dark' : 'light'))}
          />
        </>
      );
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Harness />);
    });

    act(() => {
      renderer.root.findByProps({ testID: 'pte-input-n.input' }).props.onChangeText('User Draft Lyrics');
    });
    expect(renderer.root.findByProps({ testID: 'pte-input-n.input' }).props.value).toBe('User Draft Lyrics');

    act(() => {
      renderer.root.findByProps({ 'data-testid': 'switch-theme-btn' }).props.onClick();
    });

    const inputAfterThemeSwitch = renderer.root.findByProps({ testID: 'pte-input-n.input' });
    expect(inputAfterThemeSwitch.props.value).toBe('User Draft Lyrics');
    expect(renderer.root.findByProps({ testID: 'pte-screen-s.main' }).props.style.backgroundColor).toBe('#090D16');
  });
});
