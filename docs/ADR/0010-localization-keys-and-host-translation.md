# ADR 0010: Localization Keys and Host Translation

- **Status**: Accepted
- **Date**: 2026-12-18
- **Addresses**: PTE-AUD-003

## Context

All visible text was literal. LODNARB needs English and Italian with labels as keys, and hosts
own their translation catalogs.

## Decision

1. Every visible string may have a `*Key` sibling. Ids, state keys and option values are never
   translated.
2. Lookup order: the host `translate(key, language)` for the language and its base language, then
   the definition's bundled `strings`, then the fallback language, then the literal text.
   `MISSING_TRANSLATION` is reported once per key.
3. The resolver puts localized text on nodes (`text`, `options`, `tabItems`), screens, tabs,
   groups and the shell. Engine text (confirmation, banners, fallbacks, validation messages)
   uses `pte.*` keys with `{name}` parameters.
4. Runtime option lists come from the host through `optionsSource` / `optionSources`.

## Consequences

Switching language re-resolves text without remounting inputs or losing drafts. PTE ships no
translation catalog of its own beyond English fallbacks.
