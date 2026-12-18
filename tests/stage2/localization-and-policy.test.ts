// Stage 2 regression tests: localization, runtime options and the context-aware string policy
// (PTE-AUD-003, -015, ADR 0010, 0011).
import { describe, expect, it } from 'vitest';
import {
  createTranslator,
  resolvePresentationTree,
  validateScreenFields,
  validateThemeDefinition,
  validateUiDefinition,
} from '@postcog/core';
import { PostCogUiDefinition } from '@postcog/schemas';
import { standalone, uiWith } from '../audit/helpers';

const ui: PostCogUiDefinition = uiWith(
  [
    {
      id: 'n.prompt',
      type: 'text-input',
      props: { label: 'Prompt', labelKey: 'studio.prompt', placeholder: 'Describe', placeholderKey: 'studio.prompt.hint' },
      accessibility: { label: 'Prompt field', labelKey: 'studio.prompt.a11y' },
      field: { stateKey: 'prompt', required: true },
    },
    {
      id: 'n.style',
      type: 'select',
      props: { label: 'Style', labelKey: 'studio.style' },
      field: { stateKey: 'style', options: [{ value: 'jazz', label: 'Jazz', labelKey: 'style.jazz' }, { value: 'rock', label: 'Rock' }] },
    },
    { id: 'n.model', type: 'select', props: { label: 'Model' }, field: { stateKey: 'model', optionsSource: 'models' } },
    { id: 'n.t', type: 'text', props: { text: 'Hello', textKey: 'studio.hello' } },
  ],
  {
    strings: {
      en: { 'studio.prompt': 'Prompt', 'studio.hello': 'Hello', 'style.jazz': 'Jazz' },
      it: { 'studio.prompt': 'Richiesta', 'studio.hello': 'Ciao', 'style.jazz': 'Jazz (it)', 'studio.prompt.hint': 'Descrivi' },
    },
  }
);

describe('localization keys with host translation', () => {
  it('uses bundled strings for the active language and falls back with diagnostics', () => {
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, localization: { language: 'it' } });
    const [prompt, style, , text] = tree.activeScreen!.children;
    expect(prompt.text).toMatchObject({ label: 'Richiesta', placeholder: 'Descrivi', accessibilityLabel: 'Prompt field' });
    expect(style.text.label).toBe('Style');
    expect(style.options).toEqual([{ value: 'jazz', label: 'Jazz (it)' }, { value: 'rock', label: 'Rock' }]);
    expect(text.resolvedText).toBe('Ciao');
    const missing = tree.diagnostics.filter((d) => d.code === 'MISSING_TRANSLATION').map((d) => d.path);
    expect(missing).toEqual(expect.arrayContaining(['$.node(n.prompt).accessibility.label', '$.node(n.style).props.label']));
  });

  it('prefers the host translate function and supports any language with base-language fallback', () => {
    const translate = (key: string, lang: string) => (lang === 'pt' && key === 'studio.prompt' ? 'Pedido' : undefined);
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, localization: { language: 'pt-BR', translate } });
    expect(tree.activeScreen!.children[0].text.label).toBe('Pedido');
    expect(tree.language).toBe('pt-BR');
  });

  it('takes the language from the host context and changes at runtime without changing ids or values', () => {
    const state = { prompt: 'x', style: 'jazz' };
    const en = resolvePresentationTree({ ui, hostContext: { ...standalone(), language: 'en' }, state });
    const it_ = resolvePresentationTree({ ui, hostContext: { ...standalone(), language: 'it' }, state });
    expect(en.activeScreen!.children[0].text.label).toBe('Prompt');
    expect(it_.activeScreen!.children[0].text.label).toBe('Richiesta');
    expect(en.effectiveSubmissionState).toEqual(it_.effectiveSubmissionState);
    expect(en.activeScreen!.children.map((c) => c.spec.id)).toEqual(it_.activeScreen!.children.map((c) => c.spec.id));
  });

  it('localizes validation messages through pte.validation.* keys', () => {
    const translate = (key: string, lang: string) =>
      lang === 'it' && key === 'pte.validation.required' ? '{label} è obbligatorio.' : undefined;
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {}, localization: { language: 'it', translate } });
    const result = validateScreenFields(ui, 's.main', {}, tree);
    expect(result.errors[0].message).toBe('Richiesta è obbligatorio.');
  });

  it('a throwing host translator falls back safely', () => {
    const t = createTranslator(undefined, { language: 'de', translate: () => { throw new Error('boom'); } });
    expect(t.t('k', 'Fallback')).toBe('Fallback');
    expect(t.diagnostics[0].code).toBe('MISSING_TRANSLATION');
  });

  it('rejects invalid language tags and keys at validation', () => {
    expect(validateUiDefinition({ ...uiWith([]), strings: { 'not a tag': { a: 'b' } } }).valid).toBe(false);
    expect(validateUiDefinition(uiWith([{ id: 'n.t', type: 'text', props: { text: 'x', textKey: 'bad key!' } }])).valid).toBe(false);
  });
});

describe('runtime option bindings', () => {
  it('offers host-supplied options and validates against them', () => {
    const optionSources = { models: [{ value: 'm.small', label: 'Small' }, { value: 'm.large', label: 'Large' }] };
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: { prompt: 'p', model: 'm.large' }, optionSources });
    expect(tree.activeScreen!.children[2].options?.map((o) => o.value)).toEqual(['m.small', 'm.large']);
    expect(validateScreenFields(ui, 's.main', {}, tree).valid).toBe(true);
  });

  it('reports a missing source and offers nothing', () => {
    const tree = resolvePresentationTree({ ui, hostContext: standalone(), state: {} });
    expect(tree.activeScreen!.children[2].options).toEqual([]);
    expect(tree.diagnostics.map((d) => d.code)).toContain('OPTION_SOURCE_MISSING');
  });
});

describe('context-aware string policy', () => {
  const text = (value: string) => uiWith([{ id: 'n.t', type: 'text', props: { text: value } }]);
  const fontTheme = (font: string) => ({
    schemaVersion: '1.1.0', id: 't.font', name: 'Font', version: '1.0.0',
    appearances: { light: { typography: { fontFamilySans: font } } },
  });

  it('accepts URLs and markup prose in text and data positions', () => {
    for (const value of ['https://example.org', 'Use <script> carefully', 'onload="x" is an attribute', 'content://x']) {
      expect(validateUiDefinition(text(value)).valid).toBe(true);
    }
  });

  it('rejects whole-value script URIs everywhere', () => {
    for (const value of ['javascript:alert(1)', ' JavaScript:x', 'vbscript:x', 'data:text/html,<b>', 'data:image/svg+xml,<svg/>']) {
      expect(validateUiDefinition(text(value)).diagnostics.map((d) => d.code)).toContain('EXECUTABLE_CONTENT_FORBIDDEN');
    }
  });

  it('rejects every URI scheme, separators and traversal in resource positions', () => {
    for (const font of ['https://x/f.woff2', 'file:///f.ttf', 'content://fonts/1', 'intent://x', 'data:font/woff2;base64,AA', 'asset:/f.ttf', 'fonts/Inter.ttf', '..\\fonts\\a']) {
      expect(validateThemeDefinition(fontTheme(font)).valid).toBe(false);
    }
    expect(validateThemeDefinition(fontTheme('Inter, system-ui')).valid).toBe(true);
  });

  it('accepts typed resource references only', () => {
    expect(validateUiDefinition(uiWith([{ id: 'n.b', type: 'button', props: { label: 'Go', icon: { kind: 'icon', id: 'play' } } }])).valid).toBe(true);
    expect(validateUiDefinition(uiWith([{ id: 'n.b', type: 'button', props: { label: 'Go', icon: { kind: 'icon', id: 'https://x/i.png' } as never } }])).valid).toBe(false);
  });
});
