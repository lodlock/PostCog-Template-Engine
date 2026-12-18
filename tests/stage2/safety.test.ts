// Stage 2 regression tests: item 2.4 (PTE-AUD-013, -014, -024, -026).
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  capDiagnostics,
  createDiagnostic,
  createStandaloneHostContext,
  evaluateCondition,
  getOwn,
  hasOwn,
  inspectUntrustedInput,
  measureUtf8Bytes,
  resolvePresentationTree,
  resolveTheme,
  validateUiDefinition,
} from '@postcog/core';
import { PostCogUiDefinition, PTE_SCHEMA_VERSION } from '@postcog/schemas';

function ui(children: PostCogUiDefinition['screens'][number]['children']): PostCogUiDefinition {
  return {
    schemaVersion: PTE_SCHEMA_VERSION,
    id: 'stage2.safety',
    kind: 'module',
    title: 'Safety',
    version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [{ id: 's.main', route: '/main', title: 'Main', children }],
  };
}

describe('2.4 bounded traversal', () => {
  it('detects a cycle through an array with one diagnostic', () => {
    const arr: unknown[] = [];
    arr.push(arr);
    const res = inspectUntrustedInput({ list: arr });
    expect(res.ok).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toEqual(['CYCLIC_REFERENCE']);
  });

  it('accepts a shared (non-cyclic) reference used twice', () => {
    const shared = { a: 1 };
    const res = inspectUntrustedInput({ x: shared, y: shared });
    expect(res.ok).toBe(true);
    expect(res.sanitized).toEqual({ x: { a: 1 }, y: { a: 1 } });
  });

  it('stops a shared-reference DAG within the node budget at the default depth, quickly', () => {
    let level: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 22; i += 1) {
      level = { a: level, b: level };
    }
    const t = performance.now();
    const res = inspectUntrustedInput(level);
    const elapsed = performance.now() - t;
    expect(res.ok).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toEqual(['NODE_BUDGET_EXCEEDED']);
    expect(elapsed).toBeLessThan(2000);
  });

  it('caps array length', () => {
    const res = inspectUntrustedInput({ list: new Array(10).fill(1) }, { maxArrayLength: 5 });
    expect(res.diagnostics.map((d) => d.code)).toEqual(['ARRAY_TOO_LONG']);
  });

  it('reports a depth violation once instead of once per path', () => {
    let level: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 30; i += 1) {
      level = { a: level, b: level };
    }
    const res = inspectUntrustedInput(level, { maxDepth: 10 });
    expect(res.diagnostics.filter((d) => d.code === 'MAX_DEPTH_EXCEEDED')).toHaveLength(1);
  });

  it('rejects oversized component trees before schema validation', () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ id: `n.${i}`, type: 'text', props: { text: 'x' } }));
    const res = validateUiDefinition(ui(many));
    expect(res.diagnostics.map((d) => d.code)).toEqual(['MAX_COMPONENTS_EXCEEDED']);
  });

  it('caps diagnostics and keeps errors first', () => {
    const list = [
      ...Array.from({ length: 150 }, () => createDiagnostic('NULL_VALUE_IGNORED', 'warning', '$', 'w')),
      createDiagnostic('SCHEMA_VALIDATION_ERROR', 'error', '$', 'e'),
    ];
    const capped = capDiagnostics(list, 10);
    expect(capped).toHaveLength(10);
    expect(capped[0].code).toBe('SCHEMA_VALIDATION_ERROR');
    expect(capped[9].code).toBe('DIAGNOSTICS_TRUNCATED');
  });
});

describe('2.4 platform-independent UTF-8 measurement (PTE-AUD-024)', () => {
  it('matches TextEncoder for ASCII, BMP, astral and lone surrogate input', () => {
    const encoder = new TextEncoder();
    for (const sample of ['abc', 'Perché è così', '漢字テスト', '🎵🎶 music', 'lone \ud800 surrogate', '\udc00x']) {
      expect(measureUtf8Bytes(sample)).toBe(encoder.encode(sample).byteLength);
    }
  });
});

describe('2.4 own-property lookups (PTE-AUD-014)', () => {
  it('ignores inherited Object.prototype members', () => {
    expect(getOwn({}, 'toString')).toBeUndefined();
    expect(hasOwn({}, 'constructor')).toBe(false);
    expect(evaluateCondition({ kind: 'equals', stateKey: 'constructor', value: null }, {}, {})).toBe(false);
    expect(evaluateCondition({ kind: 'capability', capability: 'toString' }, {}, {})).toBe(false);
  });

  it('resolves prototype-named node ids, collapsed state and section order without crashing', () => {
    const def = ui([
      {
        id: 'constructor',
        type: 'collapsible-panel',
        customization: { collapsible: true, defaultCollapsed: true },
        children: [
          { id: 'toString', type: 'text', customization: { reorderable: true }, props: { text: 'A' } },
          { id: 'valueOf', type: 'text', customization: { reorderable: true }, props: { text: 'B' } },
        ],
      },
    ]);
    expect(validateUiDefinition(def).valid).toBe(true);
    const tree = resolvePresentationTree({
      ui: def,
      hostContext: createStandaloneHostContext({ profileId: 'p' }),
      userCustomization: {
        schemaVersion: PTE_SCHEMA_VERSION,
        profileId: 'p',
        global: { sectionOrder: { constructor: ['valueOf', 'toString'] } },
      },
      state: {},
      sessionCollapsedState: {},
    });
    const panel = tree.activeScreen!.children[0];
    expect(panel.collapsed).toBe(true);
    expect(panel.children.map((c) => c.spec.id)).toEqual(['valueOf', 'toString']);
  });

  it('does not treat a prototype-named theme id or alias as a catalog entry', () => {
    const { theme, diagnostics } = resolveTheme({
      hostContext: createStandaloneHostContext({ profileId: 'p' }),
      applicationTheme: {
        schemaVersion: PTE_SCHEMA_VERSION,
        id: 'app',
        name: 'App',
        version: '1.0.0',
        extends: 'hasOwnProperty',
        appearances: { light: { colors: { accent: '$colors.constructor' } } },
      },
      userCustomization: { schemaVersion: PTE_SCHEMA_VERSION, profileId: 'p', global: { activeThemeId: 'toString' } },
    });
    expect(theme.colors.accent.startsWith('#')).toBe(true);
    expect(diagnostics.map((d) => d.code)).toContain('INVALID_TOKEN_REFERENCE');
  });
});
