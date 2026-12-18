// Stage 2 regression tests: schema 1.1 forward compatibility (PTE-AUD-001, -025, ADR 0006).
import { describe, expect, it } from 'vitest';
import {
  getDegradedInfo,
  PteConfigurationStore,
  PTE_UNSUPPORTED_COMPONENT_TYPE,
  validateHostContext,
  validateThemeDefinition,
  validateUiDefinition,
  validateUserCustomization,
} from '@postcog/core';
import {
  ComponentNodeSpec,
  PTE_SCHEMA_VERSION,
  SUPPORTED_SCHEMA_MAJOR,
  SUPPORTED_SCHEMA_MINOR,
} from '@postcog/schemas';
import { uiWith } from '../audit/helpers';

const NEWER = `${SUPPORTED_SCHEMA_MAJOR}.${SUPPORTED_SCHEMA_MINOR + 1}.0`;
const NEXT_MAJOR = `${SUPPORTED_SCHEMA_MAJOR + 1}.0.0`;

function newer(children: ComponentNodeSpec[] | Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return { ...uiWith(children as ComponentNodeSpec[]), schemaVersion: NEWER, ...extra };
}

function findNode(ui: { screens: Array<{ children?: ComponentNodeSpec[] }> }, id: string): ComponentNodeSpec | undefined {
  const walk = (nodes: ComponentNodeSpec[] | undefined): ComponentNodeSpec | undefined => {
    for (const n of nodes ?? []) {
      if (n.id === id) return n;
      const found = walk(n.children);
      if (found) return found;
    }
    return undefined;
  };
  for (const s of ui.screens) {
    const found = walk(s.children);
    if (found) return found;
  }
  return undefined;
}

describe('schema version modes', () => {
  it('engine is 1.1 and validates known versions strictly', () => {
    expect(PTE_SCHEMA_VERSION).toBe('1.1.0');
    for (const v of ['1.0.0', '1.1.0']) {
      const r = validateUiDefinition({ ...uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }]), schemaVersion: v, extra: 1 });
      expect(r.valid).toBe(false);
      expect(r.compatibility === undefined || r.compatibility.mode === 'strict').toBe(true);
    }
    const ok = validateUiDefinition(uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }]));
    expect(ok.valid).toBe(true);
    expect(ok.compatibility?.mode).toBe('strict');
  });

  it('rejects an unsupported major version', () => {
    const r = validateUiDefinition({ ...uiWith([]), schemaVersion: NEXT_MAJOR });
    expect(r.valid).toBe(false);
    expect(r.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION')).toBe(true);
  });
});

describe('tolerant mode for newer minor versions', () => {
  it('ignores unknown presentation properties with diagnostics', () => {
    const r = validateUiDefinition(
      newer([{ id: 'n.t', type: 'text', props: { text: 'x', futureFlourish: true }, futureLayout: 'grid' }], {
        futureRoot: { a: 1 },
      })
    );
    expect(r.valid).toBe(true);
    expect(r.compatibility?.mode).toBe('tolerant');
    expect(r.compatibility?.ignoredFields).toEqual(
      expect.arrayContaining(['$.futureRoot', '$.screens[0].children[0].props.futureFlourish', '$.screens[0].children[0].futureLayout'])
    );
    expect(r.diagnostics.filter((d) => d.code === 'UNKNOWN_FIELD_IGNORED')).toHaveLength(3);
    expect((r.value as unknown as Record<string, unknown>).futureRoot).toBeUndefined();
    expect(r.compatibility?.degradedNodes).toEqual([]);
  });

  it('degrades an unknown component type to a visible fallback and records the original type', () => {
    const r = validateUiDefinition(newer([{ id: 'n.p', type: 'progress-ring', props: { label: 'Load' } }]));
    expect(r.valid).toBe(true);
    const node = findNode(r.value!, 'n.p')!;
    expect(node.type).toBe(PTE_UNSUPPORTED_COMPONENT_TYPE);
    expect(getDegradedInfo(node)).toEqual({ reasons: ['unsupported-component-type'], originalType: 'progress-ring' });
    expect(r.diagnostics.some((d) => d.code === 'UNSUPPORTED_COMPONENT_TYPE')).toBe(true);
  });

  it('never interprets unknown action semantics permissively: the control is degraded', () => {
    const r = validateUiDefinition(
      newer([
        {
          id: 'n.go',
          type: 'button',
          props: { label: 'Go' },
          action: { actionId: 'audit.go', requiresAuthorization: 'admin-only' },
        },
      ])
    );
    expect(r.valid).toBe(true);
    const node = findNode(r.value!, 'n.go')!;
    expect(getDegradedInfo(node)?.reasons[0]).toMatch(/^unsupported-semantics:/);
    expect(r.diagnostics.some((d) => d.code === 'UNSUPPORTED_SEMANTICS')).toBe(true);
    expect(r.diagnostics.some((d) => d.code === 'UNKNOWN_FIELD_IGNORED')).toBe(false);
  });

  it('degrades a node with an unknown condition kind instead of dropping the condition', () => {
    const r = validateUiDefinition(
      newer([
        {
          id: 'n.secret',
          type: 'text',
          props: { text: 'x' },
          visibility: { kind: 'role-is', role: 'admin' },
        },
      ])
    );
    expect(r.valid).toBe(true);
    const node = findNode(r.value!, 'n.secret')!;
    expect(node.visibility).toBeUndefined();
    expect(getDegradedInfo(node)).toBeDefined();
  });

  it('degrades nodes bound to a shared input with unknown semantics', () => {
    const r = validateUiDefinition(
      newer(
        [{ id: 'n.k', type: 'text-input', props: { label: 'Key' }, field: { stateKey: 'apiKey' } }],
        { inputs: { apiKey: { type: 'string', encryptAtRest: true } } }
      )
    );
    expect(r.valid).toBe(true);
    expect(getDegradedInfo(findNode(r.value!, 'n.k')!)).toBeDefined();
  });

  it('removes a header action with unknown semantics rather than leaving it executable', () => {
    const ui = newer([{ id: 'n.t', type: 'text', props: { text: 'x' } }], {
      shell: {
        id: 'shell',
        title: 'Shell',
        headerActions: [
          { id: 'h.ok', label: 'OK', action: { actionId: 'audit.ok' } },
          { id: 'h.bad', label: 'Bad', action: { actionId: 'audit.bad', escalate: true } },
        ],
      },
    });
    const r = validateUiDefinition(ui);
    expect(r.valid).toBe(true);
    expect(r.value!.shell!.headerActions!.map((a) => a.id)).toEqual(['h.ok']);
  });

  it('turns customization off when the customization policy has unknown semantics', () => {
    const r = validateUiDefinition(
      newer([{ id: 'n.t', type: 'text', props: { text: 'x' } }], {
        customizationPolicy: { allowThemeOverride: true, allowRemoteThemes: true },
      })
    );
    expect(r.valid).toBe(true);
    expect(r.value!.customizationPolicy).toEqual({
      allowThemeOverride: false,
      allowDensityOverride: false,
      allowModeSwitch: false,
      allowSectionReordering: false,
    });
  });

  it('still enforces strict rules after normalization (no laundering of invalid values)', () => {
    const r = validateUiDefinition(newer([{ id: 'n.t', type: 'text', props: { text: 'x' }, presentationLevel: 'expert' }]));
    expect(r.valid).toBe(false);
  });

  it('tolerates newer-minor theme, user and host documents', () => {
    const theme = validateThemeDefinition({
      schemaVersion: NEWER, id: 'future.theme', name: 'Future', version: '1.0.0',
      appearances: { light: { colors: { accent: '#112233' }, gradients: { hero: 'x' } } },
    });
    expect(theme.valid).toBe(true);
    expect(theme.compatibility?.ignoredFields).toEqual(['$.appearances.light.gradients']);

    const user = validateUserCustomization({ schemaVersion: NEWER, profileId: 'p.a', global: { hapticFeedback: true } });
    expect(user.valid).toBe(true);

    const host = validateHostContext({
      schemaVersion: NEWER, mode: 'standalone', profileId: 'p.a', appearance: 'light', capabilities: {},
      policy: {}, telemetry: { enabled: false },
    });
    expect(host.valid).toBe(true);
  });
});

describe('required extensions and features (fail closed)', () => {
  it('rejects a definition requiring an extension the host does not support', () => {
    const ui = { ...uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }]), requiredExtensions: ['acme.payments'] };
    expect(validateUiDefinition(ui).valid).toBe(false);
    expect(validateUiDefinition(ui, { supportedExtensions: ['acme.payments'] }).valid).toBe(true);
  });

  it('rejects a definition requiring an unknown engine feature', () => {
    const ok = { ...uiWith([{ id: 'n.t', type: 'text', props: { text: 'x' } }]), requiredFeatures: ['inputs', 'localization'] };
    expect(validateUiDefinition(ok).valid).toBe(true);
    const bad = { ...ok, requiredFeatures: ['holograms'] };
    const r = validateUiDefinition(bad);
    expect(r.valid).toBe(false);
    expect(r.diagnostics.some((d) => d.code === 'REQUIRED_FEATURE_UNSUPPORTED')).toBe(true);
  });
});

describe('tab item screen references (PTE-AUD-025)', () => {
  it('rejects a tab item pointing at an unknown screen', () => {
    const r = validateUiDefinition(
      uiWith([{ id: 'n.tabs', type: 'tabs', props: { tabItems: [{ id: 't.a', label: 'A', screenId: 's.missing' }] } }])
    );
    expect(r.valid).toBe(false);
    expect(r.diagnostics.some((d) => d.code === 'INVALID_SCREEN_REFERENCE')).toBe(true);
  });
});

describe('typed custom component properties', () => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['bpm'],
    properties: { bpm: { type: 'integer', minimum: 20, maximum: 300 } },
  };

  it('validates customProps against the registered property schema', () => {
    const good = uiWith([{ id: 'n.c', type: 'studio:metronome', customProps: { bpm: 120 } }]);
    expect(validateUiDefinition(good, { componentPropSchemas: { 'studio:metronome': schema } }).valid).toBe(true);
    const bad = uiWith([{ id: 'n.c', type: 'studio:metronome', customProps: { bpm: 9000 } }]);
    const r = validateUiDefinition(bad, { componentPropSchemas: { 'studio:metronome': schema } });
    expect(r.valid).toBe(false);
    expect(r.diagnostics.some((d) => d.code === 'CUSTOM_PROPS_INVALID')).toBe(true);
    expect(JSON.stringify(r.diagnostics)).not.toContain('9000');
  });

  it('warns when no schema is registered and rejects customProps on built-in types', () => {
    const unverified = validateUiDefinition(uiWith([{ id: 'n.c', type: 'studio:metronome', customProps: { bpm: 1 } }]));
    expect(unverified.valid).toBe(true);
    expect(unverified.diagnostics.some((d) => d.code === 'CUSTOM_PROPS_UNVERIFIED')).toBe(true);
    const builtin = validateUiDefinition(uiWith([{ id: 'n.c', type: 'text', customProps: { bpm: 1 } }]));
    expect(builtin.valid).toBe(false);
  });
});

describe('original document preservation for export and round trips', () => {
  it('keeps unknown newer-minor fields in the exported UI while running the normalized one', () => {
    const store = new PteConfigurationStore();
    const doc = newer([{ id: 'n.t', type: 'text', props: { text: 'x', futureFlourish: true } }], { futureRoot: { a: 1 } });
    const outcome = store.importUiJson(JSON.stringify(doc));
    expect(outcome.accepted).toBe(true);
    expect((store.getActiveUi() as unknown as Record<string, unknown>).futureRoot).toBeUndefined();
    const exported = JSON.parse(store.exportUiJson()!);
    expect(exported.futureRoot).toEqual({ a: 1 });
    expect(exported.screens[0].children[0].props.futureFlourish).toBe(true);
    expect(exported.schemaVersion).toBe(NEWER);
  });

  it('keeps unknown fields in exported imported themes and profile customizations', () => {
    const store = new PteConfigurationStore();
    store.importThemeJson(
      { schemaVersion: NEWER, id: 'future.theme', name: 'Future', version: '1.0.0', appearances: { light: { gradients: { a: 1 } } } },
      { activate: true }
    );
    expect(JSON.parse(store.exportThemeJson()).appearances.light.gradients).toEqual({ a: 1 });

    store.importUserCustomizationJson('p.a', { schemaVersion: NEWER, profileId: 'p.a', global: { hapticFeedback: true } });
    expect(JSON.parse(store.exportUserCustomizationJson('p.a')).global.hapticFeedback).toBe(true);
    store.resetProfileCustomization('p.a');
    expect(JSON.parse(store.exportUserCustomizationJson('p.a')).global).toEqual({});
  });
});
