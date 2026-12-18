import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createStandaloneHostContext,
  resolvePresentationTree,
  validateScreenFields,
} from '@postcog/core';
import { PostCogUiDefinition, PostCogUserCustomization, PTE_SCHEMA_VERSION } from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..');
const musicUi = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'templates/music-studio.ui.json'), 'utf8')
) as PostCogUiDefinition;

describe('Progressive Disclosure, Protection & Field Validation', () => {
  it('allows hiding optional fields/sections while protecting required and critical nodes', () => {
    const user: PostCogUserCustomization = {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'default',
      global: {
        presentationMode: 'advanced',
      },
      modules: {
        'module.music-studio': {
          hiddenNodeIds: ['music.lyrics', 'music.style', 'music.status'],
          expandedPanelIds: ['panel.advanced-generation'],
        },
      },
    };

    const hostContext = createStandaloneHostContext({
      profileId: 'default',
      capabilities: {
        'audio.referenceInput': { supported: true, authorized: true },
      },
    });

    const tree = resolvePresentationTree({
      ui: musicUi,
      hostContext,
      userCustomization: user,
      state: {
        instrumentalOnly: false,
        musicalStyle: 'Ambient cello',
        lyrics: 'Some lyrics',
      },
    });

    const findNode = (id: string) => {
      const walk = (nodes: typeof tree.screens[0]['children']): (typeof nodes)[number] | undefined => {
        for (const n of nodes) {
          if (n.spec.id === id) return n;
          const child = walk(n.children);
          if (child) return child;
        }
        return undefined;
      };
      return walk(tree.activeScreen!.children);
    };

    // Optional lyrics can be hidden
    const lyricsNode = findNode('music.lyrics');
    expect(lyricsNode?.visible).toBe(false);
    expect(lyricsNode?.hiddenByReason).toBe('user-hidden');

    // Required musical style and critical status remain visible and protected
    const styleNode = findNode('music.style');
    expect(styleNode?.visible).toBe(true);
    expect(styleNode?.protectedFromHiding).toBe(true);

    const statusNode = findNode('music.status');
    expect(statusNode?.visible).toBe(true);
    expect(statusNode?.protectedReason).toBe('critical-status');

    expect(
      tree.diagnostics.filter((d) => d.code === 'CUSTOMIZATION_BLOCKED_PROTECTED_NODE').length
    ).toBeGreaterThanOrEqual(2);

    // Advanced panel expanded via user customization
    const panelNode = findNode('panel.advanced-generation');
    expect(panelNode?.collapsed).toBe(false);
  });

  it('distinguishes capability support vs authorization and presentation levels', () => {
    const basicTree = resolvePresentationTree({
      ui: musicUi,
      hostContext: createStandaloneHostContext({
        capabilities: {
          'audio.referenceInput': { supported: true, authorized: false },
        },
      }),
      userCustomization: {
        schemaVersion: PTE_SCHEMA_VERSION,
        profileId: 'default',
        global: { presentationMode: 'basic' },
      },
      state: { instrumentalOnly: true },
    });

    const children = basicTree.activeScreen!.children;
    const refSection = children.find((n) => n.spec.id === 'section.reference-audio');
    const advPanel = children.find((n) => n.spec.id === 'panel.advanced-generation');

    expect(refSection?.visible).toBe(false);
    expect(refSection?.hiddenByReason).toBe('presentation-mode');
    expect(advPanel?.visible).toBe(false);

    const standardTree = resolvePresentationTree({
      ui: musicUi,
      hostContext: createStandaloneHostContext({
        capabilities: {
          'audio.referenceInput': { supported: true, authorized: false },
        },
      }),
      state: { instrumentalOnly: false },
    });

    const refStd = standardTree.activeScreen!.children.find((n) => n.spec.id === 'section.reference-audio');
    expect(refStd?.visible).toBe(false);
    expect(refStd?.hiddenByReason).toBe('capability-unauthorized');
    expect(refStd?.unauthorizedCapabilities).toContain('audio.referenceInput');
  });

  it('enforces required field validation even when a required field is hidden by mode/parent', () => {
    const minimalRequiredUi: PostCogUiDefinition = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'test.hidden-validation',
      kind: 'module',
      title: 'Hidden Validation',
      version: '1.0.0',
      defaults: { defaultScreenId: 'screen.main', presentationMode: 'basic' },
      screens: [
        {
          id: 'screen.main',
          route: '/main',
          title: 'Main',
          children: [
            {
              id: 'hidden.required',
              type: 'text-input',
              presentationLevel: 'advanced',
              field: {
                stateKey: 'requiredSecret',
                required: true,
                hiddenValuePolicy: 'preserve-and-validate',
              },
              props: { label: 'Required Token' },
            },
          ],
        },
      ],
    };

    const state = { requiredSecret: '' };
    const tree = resolvePresentationTree({
      ui: minimalRequiredUi,
      hostContext: createStandaloneHostContext(),
      state,
    });

    expect(tree.activeScreen?.children[0]?.visible).toBe(false);
    const validation = validateScreenFields(minimalRequiredUi, 'screen.main', state, tree);
    expect(validation.valid).toBe(false);
    expect(validation.errors[0]?.stateKey).toBe('requiredSecret');
  });

  it('reorders only reorderable children when permitted', () => {
    const user: PostCogUserCustomization = {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'default',
      global: {
        presentationMode: 'standard',
      },
      modules: {
        'module.music-studio': {
          sectionOrder: {
            'screen.compose': ['music.waveform-slot', 'panel.advanced-generation', 'section.reference-audio'],
          },
        },
      },
    };

    const tree = resolvePresentationTree({
      ui: musicUi,
      hostContext: createStandaloneHostContext({
        capabilities: {
          'audio.referenceInput': { supported: true, authorized: true },
        },
      }),
      userCustomization: user,
      state: {},
    });

    const ids = tree.activeScreen!.children.map((c) => c.spec.id);
    expect(ids.indexOf('music.waveform-slot')).toBeLessThan(ids.indexOf('panel.advanced-generation'));
    expect(ids.indexOf('panel.advanced-generation')).toBeLessThan(ids.indexOf('section.reference-audio'));
    // Protected status stays in its original slot before model section
    expect(ids.indexOf('music.status')).toBeLessThan(ids.indexOf('section.model'));
  });
});
