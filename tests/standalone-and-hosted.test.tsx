import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import {
  createActionRegistry,
  createHostedContext,
  dispatchDeclarativeAction,
  resolvePresentationTree,
} from '@postcog/core';
import { HostedWorkspaceApp } from '@postcog/example-hosted-module-demo';
import { StandaloneMusicApp } from '@postcog/example-standalone-demo';
import {
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PTE_SCHEMA_VERSION,
} from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..');
const musicUi = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'templates/music-studio.ui.json'), 'utf8')
) as PostCogUiDefinition;
const lightTheme = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'themes/postcog-default-light.theme.json'), 'utf8')
) as PostCogThemeDefinition;
const darkTheme = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'themes/postcog-default-dark.theme.json'), 'utf8')
) as PostCogThemeDefinition;

describe('Standalone & Hosted Dual-Mode Integration', () => {
  it('renders the identical music-studio.ui.json in standalone mode with shell and dispatches actions', async () => {
    const onActionResult = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <StandaloneMusicApp
          ui={musicUi}
          applicationTheme={lightTheme}
          onActionResult={onActionResult}
        />
      );
    });

    // Standalone shell is rendered
    expect(renderer.root.findByProps({ testID: 'pte-shell-shell.music-studio' })).toBeDefined();
    expect(renderer.root.findByProps({ testID: 'music-waveform-music.waveform-slot' })).toBeDefined();

    // Dispatch generate action
    await act(async () => {
      renderer.root.findByProps({ testID: 'pte-button-music.generate-btn' }).props.onPress();
    });

    expect(onActionResult).toHaveBeenCalledWith(
      expect.objectContaining({ actionId: 'music.generate', dispatched: true })
    );
  });

  it('renders the identical music-studio.ui.json in hosted mode without duplicate shell and inherits host theme', async () => {
    const moduleAccent: PostCogThemeDefinition = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'module.music.coral',
      name: 'Module Coral',
      version: '1.0.0',
      appearances: {
        dark: {
          colors: { accent: '#FB7185' },
        },
      },
    };

    const onActionResult = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <HostedWorkspaceApp
          moduleUi={musicUi}
          hostTheme={darkTheme}
          moduleThemeOverride={moduleAccent}
          onActionResult={onActionResult}
        />
      );
    });

    // Host chrome present, standalone inner shell suppressed
    expect(renderer.root.findByProps({ testID: 'hosted-workspace-chrome' })).toBeDefined();
    expect(() => renderer.root.findByProps({ testID: 'pte-shell-shell.music-studio' })).toThrow();

    // Inherited host dark theme color (#6366F1 accent, #0B1020 canvas) instead of disallowed module coral
    expect(renderer.root.findByProps({ testID: 'pte-screen-screen.compose' }).props.style.backgroundColor).toBe(
      '#0B1020'
    );
    const getBtnBg = () => {
      const btn = renderer.root.findByProps({ testID: 'pte-button-music.generate-btn' });
      const s = typeof btn.props.style === 'function' ? btn.props.style({ pressed: false }) : btn.props.style;
      return s.backgroundColor;
    };
    expect(getBtnBg()).toBe('#6366F1');

    // Now permit module accent override via host policy
    const permissiveCtx = createHostedContext({
      hostId: 'lodnarb',
      profileId: 'profile.personal',
      appearance: 'dark',
      capabilities: {
        'audio.referenceInput': { supported: true, authorized: true },
      },
      policy: {
        renderModuleShell: false,
        moduleThemePolicy: {
          allowModuleThemeOverrides: true,
          allowAccentOverride: true,
        },
      },
    });

    act(() => {
      renderer.update(
        <HostedWorkspaceApp
          moduleUi={musicUi}
          hostTheme={darkTheme}
          moduleThemeOverride={moduleAccent}
          hostContextOverride={permissiveCtx}
          onActionResult={onActionResult}
        />
      );
    });

    const getUpdatedBtnBg = () => {
      const btn = renderer.root.findByProps({ testID: 'pte-button-music.generate-btn' });
      const s = typeof btn.props.style === 'function' ? btn.props.style({ pressed: false }) : btn.props.style;
      return s.backgroundColor;
    };
    expect(getUpdatedBtnBg()).toBe('#FB7185');
  });

  it('rejects unknown or unauthorized actions through PTE action dispatcher', async () => {
    const registry = createActionRegistry({
      'music.generate': () => 'ok',
    });

    const hostCtx = createHostedContext({
      hostId: 'lodnarb',
      profileId: 'profile.restricted',
      appearance: 'light',
      capabilities: {
        'audio.referenceInput': { supported: true, authorized: false },
      },
      policy: {
        allowedActionPrefixes: ['music.'],
      },
    });

    const tree = resolvePresentationTree({
      ui: musicUi,
      hostContext: hostCtx,
      state: { musicalStyle: 'Jazz trio' },
    });

    // Unauthorized capability action blocked
    const unauthRes = await dispatchDeclarativeAction({
      ui: musicUi,
      hostContext: hostCtx,
      resolvedTree: tree,
      registry,
      binding: {
        actionId: 'music.selectReferenceAudio',
        requiredCapabilities: ['audio.referenceInput'],
      },
      sourceNodeId: 'music.select-reference',
      screenId: 'screen.compose',
      state: { musicalStyle: 'Jazz trio' },
    });
    expect(unauthRes.dispatched).toBe(false);
    expect(unauthRes.diagnostics[0]?.code).toBe('CAPABILITY_UNAUTHORIZED');

    // Disallowed prefix action blocked
    const policyRes = await dispatchDeclarativeAction({
      ui: musicUi,
      hostContext: hostCtx,
      resolvedTree: tree,
      registry,
      binding: { actionId: 'system.shellExec' },
      sourceNodeId: 'bad.btn',
      screenId: 'screen.compose',
      state: {},
    });
    expect(policyRes.dispatched).toBe(false);
    expect(policyRes.diagnostics[0]?.code).toBe('ACTION_BLOCKED_BY_HOST_POLICY');

    // Unregistered action blocked
    const missingRes = await dispatchDeclarativeAction({
      ui: musicUi,
      hostContext: hostCtx,
      resolvedTree: tree,
      registry,
      binding: { actionId: 'music.nonexistent' },
      sourceNodeId: 'missing.btn',
      screenId: 'screen.compose',
      state: {},
    });
    expect(missingRes.dispatched).toBe(false);
    expect(missingRes.diagnostics[0]?.code).toBe('ACTION_NOT_REGISTERED');
  });

  it('keeps Profile A user customizations isolated when rendering Profile B in hosted mode', () => {
    const profileAPrefs: PostCogUserCustomization = {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'profile.a',
      modules: {
        'module.music-studio': {
          hiddenNodeIds: ['music.lyrics'],
        },
      },
    };

    const profileBHostCtx = createHostedContext({
      hostId: 'lodnarb',
      profileId: 'profile.b',
      appearance: 'light',
      policy: {},
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <HostedWorkspaceApp
          moduleUi={musicUi}
          hostTheme={lightTheme}
          hostContextOverride={profileBHostCtx}
          userCustomization={profileAPrefs}
        />
      );
    });

    // Profile A hid lyrics, but Profile B must NOT inherit Profile A's hidden preference
    expect(renderer.root.findByProps({ testID: 'pte-input-music.lyrics' })).toBeDefined();
  });
});
