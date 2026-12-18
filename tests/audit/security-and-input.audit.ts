// Independent audit: untrusted input handling, executable content and URI policy (Phase G A–C).
// A failing test here is a CONFIRMED DEFECT recorded in docs/audit/SECURITY_FINDINGS.md.
// Tests prefixed "characterization" assert current behaviour to document a policy finding.
import { describe, expect, it } from 'vitest';
import {
  evaluateCondition,
  inspectUntrustedInput,
  resolvePresentationTree,
  validateThemeDefinition,
  validateUiDefinition,
} from '@postcog/core';
import { PTE_SCHEMA_VERSION } from '@postcog/schemas';
import { standalone, uiWith } from './helpers';

describe('AUD-SEC-01 shared/cyclic programmatic objects', () => {
  it('rejects a self-referencing object with a bounded number of diagnostics', () => {
    const node: Record<string, unknown> = { schemaVersion: PTE_SCHEMA_VERSION };
    node.self = node;
    const res = inspectUntrustedInput(node);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.length).toBeLessThanOrEqual(5);
  });

  it('does not traverse a shared-reference DAG exponentially (fan-out 2, maxDepth 12)', () => {
    // Every level references the next level twice. JSON.parse cannot produce this,
    // but a host passing an in-memory object can. Expected: cycle/shared detection or a
    // node-visit budget so work stays linear in distinct objects.
    let level: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 20; i += 1) {
      level = { a: level, b: level };
    }
    const res = inspectUntrustedInput(level, { maxDepth: 12 });
    // Observed: one MAX_DEPTH_EXCEEDED diagnostic per path (2^13 = 8192); at the default
    // maxDepth (24) the same input produces ~33 million visits and diagnostics.
    expect(res.diagnostics.length).toBeLessThanOrEqual(10);
  });
});

describe('AUD-SEC-02 inherited Object.prototype names used as data keys', () => {
  it('evaluates a truthy condition on an inherited name as false for empty state', () => {
    expect(evaluateCondition({ kind: 'truthy', stateKey: 'toString' }, {}, {})).toBe(false);
  });

  it('does not crash presentation resolution when a container id is an inherited name', () => {
    const ui = uiWith([
      {
        id: 'hasOwnProperty',
        type: 'vstack',
        children: [
          { id: 'n.a', type: 'text', customization: { reorderable: true }, props: { text: 'A' } },
          { id: 'n.b', type: 'text', customization: { reorderable: true }, props: { text: 'B' } },
        ],
      },
    ]);
    // The definition passes full validation (schema + semantic + safety).
    expect(validateUiDefinition(ui).valid).toBe(true);
    expect(() => resolvePresentationTree({ ui, hostContext: standalone(), state: {} })).not.toThrow();
  });
});

describe('AUD-SEC-03 characterization: executable and URI policy precision', () => {
  const textNode = (text: string) => uiWith([{ id: 'n.t', type: 'text', props: { text } }]);
  const codes = (ui: unknown) => validateUiDefinition(ui).diagnostics.map((d) => d.code);

  // SUPERSEDED (Stage 2, PTE-AUD-015, ADR 0011): the four characterizations below recorded the
  // blanket URI policy. Original assertions, kept for history:
  //   expect(codes(textNode('https://example.org/help'))).toContain('REMOTE_RESOURCE_FORBIDDEN');
  //   expect(validateUiDefinition(textNode('See https://example.org/help')).valid).toBe(true);
  //   expect(codes(textNode('Paste the <script> block into your page'))).toContain('EXECUTABLE_CONTENT_FORBIDDEN');
  //   expect(codes(stateDefaults { endpoint: 'http://127.0.0.1:8080' })).toContain('REMOTE_RESOURCE_FORBIDDEN');
  //   for content:, intent:, data:image/svg+xml in text: expect(valid).toBe(true);
  // Replacement expectations: text and data positions accept URLs and prose; whole-value script
  // URIs (including data:image/svg+xml) are rejected everywhere; resource positions (fonts)
  // reject every URI scheme, including content: and intent:.
  it('superseded: a whole-string documentation link in ordinary text is accepted', () => {
    expect(validateUiDefinition(textNode('https://example.org/help')).valid).toBe(true);
  });

  it('characterization: accepts the same link when it is not at the start of the string (inconsistent)', () => {
    expect(validateUiDefinition(textNode('See https://example.org/help')).valid).toBe(true);
  });

  it('superseded: ordinary prose mentioning a <script> tag is accepted', () => {
    expect(validateUiDefinition(textNode('Paste the <script> block into your page')).valid).toBe(true);
  });

  it('superseded: a state default holding a URL as application data is accepted', () => {
    const ui = uiWith([], { defaults: { defaultScreenId: 's.main', stateDefaults: { endpoint: 'http://127.0.0.1:8080' } } });
    expect(validateUiDefinition(ui).valid).toBe(true);
  });

  it('superseded: content: and intent: are inert in text but rejected as resources; svg data URIs are rejected', () => {
    for (const value of ['content://media/external/audio/1', 'intent://scan/#Intent;end']) {
      expect(validateUiDefinition(textNode(value)).valid).toBe(true);
    }
    expect(codes(textNode('data:image/svg+xml;base64,PHN2Zz4='))).toContain('EXECUTABLE_CONTENT_FORBIDDEN');
  });

  // SUPERSEDED (Stage 2, PTE-AUD-026). Original audit characterization, kept for history:
  //   "size limit applies only to string input, not to programmatic objects"
  //   expect(inspectUntrustedInput({ big }).ok).toBe(true);
  // Replacement expectation: programmatic objects share the same string-content budget.
  it('superseded characterization: size limit applies to string input and to programmatic objects', () => {
    const big = 'x'.repeat(600 * 1024);
    expect(inspectUntrustedInput(JSON.stringify({ big })).ok).toBe(false);
    const programmatic = inspectUntrustedInput({ big });
    expect(programmatic.ok).toBe(false);
    expect(programmatic.diagnostics.map((d) => d.code)).toContain('INPUT_TOO_LARGE');
  });

  // UPDATED TITLE (Stage 2, PTE-AUD-026). Original: "no explicit array-length cap; component limit is
  // applied only after full schema validation". The assertion below is unchanged and still holds; the
  // limit is now applied before schema validation and arrays are capped (see tests/stage2).
  it('characterization: an oversized component tree is rejected with MAX_COMPONENTS_EXCEEDED', () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ id: `n.${i}`, type: 'text', props: { text: 'x' } }));
    const res = validateUiDefinition(uiWith(many));
    expect(res.valid).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toContain('MAX_COMPONENTS_EXCEEDED');
  });
});

describe('AUD-SEC-04 positive verification of existing guards', () => {
  it('rejects __proto__ keys from parsed JSON and does not pollute Object.prototype', () => {
    const res = inspectUntrustedInput('{"schemaVersion":"1.0.0","__proto__":{"polluted":true}}');
    expect(res.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects malformed JSON, oversized strings and excessive depth before semantic work', () => {
    expect(inspectUntrustedInput('{').diagnostics[0].code).toBe('INVALID_JSON');
    expect(inspectUntrustedInput('"' + 'a'.repeat(530000) + '"').diagnostics[0].code).toBe('INPUT_TOO_LARGE');
    let deep: Record<string, unknown> = {};
    const root = deep;
    for (let i = 0; i < 30; i += 1) {
      deep.c = {};
      deep = deep.c as Record<string, unknown>;
    }
    expect(inspectUntrustedInput(root).diagnostics.some((d) => d.code === 'MAX_DEPTH_EXCEEDED')).toBe(true);
  });

  it('rejects javascript: URIs in theme font families', () => {
    const res = validateThemeDefinition({
      schemaVersion: '1.0.0',
      id: 't',
      name: 'T',
      version: '1.0.0',
      appearances: { light: { typography: { fontFamilySans: 'javascript:alert(1)' } } },
    });
    expect(res.valid).toBe(false);
  });
});
