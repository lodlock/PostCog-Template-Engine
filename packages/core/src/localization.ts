import { PostCogUiDefinition } from '@postcog/schemas';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn } from './safe-lookup';

/**
 * Localization (PTE-AUD-003, ADR 0010).
 *
 * Text fields may carry a sibling `*Key` (labelKey, textKey, titleKey, ...). The literal text
 * stays the fallback. Lookup order for a key:
 *   1. host `translate(key, language)` for the active language and its base language;
 *   2. the definition's bundled `strings[language]` (then the base language);
 *   3. the same two steps for the fallback language;
 *   4. the literal fallback text, reported once per key as MISSING_TRANSLATION.
 *
 * Ids, state keys and option values are never translated, so switching language at runtime
 * never changes what is submitted.
 */
export type HostTranslate = (key: string, language: string) => string | undefined;

export interface LocalizationOptions {
  /** BCP 47 language tag. Defaults to the host context language, then the fallback. */
  language?: string;
  fallbackLanguage?: string;
  translate?: HostTranslate;
}

export interface Translator {
  readonly language: string;
  readonly fallbackLanguage: string;
  /**
   * Returns the localized text for `key`, or `fallback` when no translation exists.
   * `{name}` placeholders are replaced from `params`.
   */
  t(key: string | undefined, fallback: string | undefined, params?: Record<string, string | number>, path?: string): string | undefined;
  /** Missing-key diagnostics collected so far (one per key). */
  readonly diagnostics: PteDiagnostic[];
}

export const DEFAULT_LANGUAGE = 'en';

function languageChain(tag: string): string[] {
  const parts = tag.split('-');
  const chain: string[] = [];
  for (let i = parts.length; i >= 1; i -= 1) {
    chain.push(parts.slice(0, i).join('-'));
  }
  return chain;
}

export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = getOwn(params, name);
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(
  ui: Pick<PostCogUiDefinition, 'strings'> | undefined,
  options: LocalizationOptions = {}
): Translator {
  const fallbackLanguage = options.fallbackLanguage ?? DEFAULT_LANGUAGE;
  const language = options.language ?? fallbackLanguage;
  const diagnostics: PteDiagnostic[] = [];
  const reported = new Set<string>();
  const cache = new Map<string, string | null>();

  const lookupIn = (key: string, lang: string): string | undefined => {
    for (const candidate of languageChain(lang)) {
      let hostValue: string | undefined;
      try {
        hostValue = options.translate?.(key, candidate);
      } catch {
        hostValue = undefined;
      }
      if (typeof hostValue === 'string') return hostValue;
      const bundled = getOwn(getOwn(ui?.strings, candidate), key);
      if (typeof bundled === 'string') return bundled;
    }
    return undefined;
  };

  const lookup = (key: string, path: string | undefined): string | undefined => {
    const cached = cache.get(key);
    if (cached !== undefined) return cached ?? undefined;
    let value = lookupIn(key, language);
    let missingInActive = value === undefined;
    if (value === undefined && fallbackLanguage !== language) {
      value = lookupIn(key, fallbackLanguage);
    }
    if (missingInActive && !reported.has(key)) {
      reported.add(key);
      diagnostics.push(
        createDiagnostic(
          'MISSING_TRANSLATION',
          'warning',
          path ?? `$.strings(${key})`,
          value === undefined
            ? `No translation for "${key}" in "${language}" or "${fallbackLanguage}"; the literal text is shown.`
            : `No translation for "${key}" in "${language}"; the "${fallbackLanguage}" text is shown.`
        )
      );
    }
    missingInActive = false;
    cache.set(key, value ?? null);
    return value;
  };

  return {
    language,
    fallbackLanguage,
    diagnostics,
    t(key, fallback, params, path) {
      const template = key ? lookup(key, path) ?? fallback : fallback;
      return template === undefined ? undefined : interpolate(template, params);
    },
  };
}
