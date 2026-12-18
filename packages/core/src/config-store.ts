import {
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PTE_SCHEMA_VERSION,
} from '@postcog/schemas';
import { BUILTIN_DEFAULT_THEME_DEFINITION } from './builtin-themes';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { InputSafetyLimits } from './safety';
import {
  validateThemeDefinition,
  validateUiDefinition,
  validateUserCustomization,
} from './validator';

export interface ImportOutcome<T> {
  accepted: boolean;
  value?: T;
  diagnostics: PteDiagnostic[];
}

/** Where a catalog theme came from. Built-in and trusted themes can never be replaced by imports. */
export type ThemeOrigin = 'builtin' | 'trusted' | 'imported';

export interface ThemeCatalogEntrySummary {
  id: string;
  name: string;
  origin: ThemeOrigin;
}

export interface ImportThemeOptions extends InputSafetyLimits {
  /**
   * Activate the imported theme immediately. Defaults to false: an import only adds the
   * theme to the imported catalog. Use previewTheme / activateTheme for an explicit flow.
   */
  activate?: boolean;
}

export interface PteConfigurationStoreOptions {
  ui?: PostCogUiDefinition;
  /** Trusted theme that is also made active. */
  theme?: PostCogThemeDefinition;
  /** Trusted themes supplied by the application or host. */
  themes?: PostCogThemeDefinition[];
  /** Upper bound on imported (untrusted) themes. Default 32. */
  maxImportedThemes?: number;
}

export const DEFAULT_MAX_IMPORTED_THEMES = 32;

/** Validated definitions are plain JSON data, so a JSON round trip is a complete deep copy. */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Transactional, profile-isolated configuration store.
 *
 * - Failed imports never overwrite currently valid configurations.
 * - Profiles cannot read or write another profile's preferences.
 * - Trusted themes (built-in, application, host) live in a separate catalog from imported
 *   themes. An import can never replace a trusted theme by reusing its id (PTE-AUD-017).
 * - Activation is explicit; preview, commit, cancel, reset and recovery are supported.
 * - Every value going in or out is deep-copied, so callers never share mutable state with
 *   the store (PTE-AUD-031).
 */
export class PteConfigurationStore {
  private activeUi?: PostCogUiDefinition;
  /** Original imported UI document (may carry newer-minor fields); used for export. */
  private activeUiSource?: Record<string, unknown>;
  /** Original imported documents by theme id / profile id, for lossless export (ADR 0006). */
  private readonly importedThemeSources = new Map<string, Record<string, unknown>>();
  private readonly profileSources = new Map<string, Record<string, unknown>>();
  private activeThemeId: string = BUILTIN_DEFAULT_THEME_DEFINITION.id;
  private previewThemeId?: string;
  private readonly trustedThemes = new Map<string, { theme: PostCogThemeDefinition; origin: ThemeOrigin }>([
    [BUILTIN_DEFAULT_THEME_DEFINITION.id, { theme: BUILTIN_DEFAULT_THEME_DEFINITION, origin: 'builtin' }],
  ]);
  private readonly importedThemes = new Map<string, PostCogThemeDefinition>();
  private readonly profileCustomizations = new Map<string, PostCogUserCustomization>();
  private readonly maxImportedThemes: number;

  constructor(initial?: PteConfigurationStoreOptions) {
    this.maxImportedThemes = Math.max(0, initial?.maxImportedThemes ?? DEFAULT_MAX_IMPORTED_THEMES);
    for (const theme of initial?.themes ?? []) {
      this.registerTrustedTheme(theme);
    }
    if (initial?.theme) {
      this.registerTrustedTheme(initial.theme);
      this.activeThemeId = initial.theme.id;
    }
    if (initial?.ui) {
      this.activeUi = cloneJson(initial.ui);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* UI                                                                       */
  /* ------------------------------------------------------------------------ */

  getActiveUi(): PostCogUiDefinition | undefined {
    return this.activeUi ? cloneJson(this.activeUi) : undefined;
  }

  /**
   * Exports the active UI. When it was imported, the original document is exported, so
   * fields from a newer schema minor that this engine ignored are not lost.
   */
  exportUiJson(): string | undefined {
    const doc = this.activeUiSource ?? this.activeUi;
    return doc ? JSON.stringify(doc, null, 2) : undefined;
  }

  /* ------------------------------------------------------------------------ */
  /* Themes                                                                   */
  /* ------------------------------------------------------------------------ */

  private lookupTheme(themeId: string): { theme: PostCogThemeDefinition; origin: ThemeOrigin } | undefined {
    const trusted = this.trustedThemes.get(themeId);
    if (trusted) return trusted;
    const imported = this.importedThemes.get(themeId);
    return imported ? { theme: imported, origin: 'imported' } : undefined;
  }

  /** The committed active theme (ignores an uncommitted preview). */
  getActiveTheme(): PostCogThemeDefinition {
    const found = this.lookupTheme(this.activeThemeId) ?? this.trustedThemes.get(BUILTIN_DEFAULT_THEME_DEFINITION.id)!;
    return cloneJson(found.theme);
  }

  /** The theme to display: the preview while one is open, otherwise the active theme. */
  getEffectiveTheme(): PostCogThemeDefinition {
    if (this.previewThemeId) {
      const preview = this.lookupTheme(this.previewThemeId);
      if (preview) return cloneJson(preview.theme);
    }
    return this.getActiveTheme();
  }

  getPreviewThemeId(): string | undefined {
    return this.previewThemeId;
  }

  getThemeOrigin(themeId: string): ThemeOrigin | undefined {
    return this.lookupTheme(themeId)?.origin;
  }

  listThemes(): ThemeCatalogEntrySummary[] {
    const out: ThemeCatalogEntrySummary[] = [];
    for (const [id, entry] of this.trustedThemes) {
      out.push({ id, name: entry.theme.name, origin: entry.origin });
    }
    for (const [id, theme] of this.importedThemes) {
      out.push({ id, name: theme.name, origin: 'imported' });
    }
    return out;
  }

  /** Deep copy of the merged catalog, suitable for resolveTheme's themeCatalog. */
  getThemeCatalogRecord(): Record<string, PostCogThemeDefinition> {
    const out: Record<string, PostCogThemeDefinition> = {};
    for (const [id, theme] of this.importedThemes) {
      out[id] = cloneJson(theme);
    }
    for (const [id, entry] of this.trustedThemes) {
      out[id] = cloneJson(entry.theme);
    }
    return out;
  }

  /**
   * Registers an application- or host-supplied theme. Trusted registration wins over an
   * imported theme with the same id, which is removed.
   */
  registerTrustedTheme(theme: PostCogThemeDefinition): void {
    this.importedThemes.delete(theme.id);
    this.importedThemeSources.delete(theme.id);
    const existing = this.trustedThemes.get(theme.id);
    this.trustedThemes.set(theme.id, {
      theme: cloneJson(theme),
      origin: existing?.origin === 'builtin' ? 'builtin' : 'trusted',
    });
  }

  /** Activates a catalog theme. Clears any open preview. */
  activateTheme(themeId: string): boolean {
    if (!this.lookupTheme(themeId)) {
      return false;
    }
    this.activeThemeId = themeId;
    this.previewThemeId = undefined;
    return true;
  }

  /** @deprecated Use activateTheme. Kept for 1.0 callers. */
  setActiveThemeById(themeId: string): boolean {
    return this.activateTheme(themeId);
  }

  /** Opens a preview of a catalog theme without changing the committed active theme. */
  previewTheme(themeId: string): boolean {
    if (!this.lookupTheme(themeId)) {
      return false;
    }
    this.previewThemeId = themeId;
    return true;
  }

  commitPreview(): boolean {
    if (!this.previewThemeId) return false;
    return this.activateTheme(this.previewThemeId);
  }

  cancelPreview(): void {
    this.previewThemeId = undefined;
  }

  resetThemeToBuiltInDefaults(): PostCogThemeDefinition {
    this.activeThemeId = BUILTIN_DEFAULT_THEME_DEFINITION.id;
    this.previewThemeId = undefined;
    return this.getActiveTheme();
  }

  /**
   * Removes an imported theme. If it was active or previewed, the store recovers to the
   * built-in default rather than pointing at a missing theme.
   */
  removeImportedTheme(themeId: string): boolean {
    if (!this.importedThemes.delete(themeId)) {
      return false;
    }
    this.importedThemeSources.delete(themeId);
    if (this.activeThemeId === themeId) {
      this.activeThemeId = BUILTIN_DEFAULT_THEME_DEFINITION.id;
    }
    if (this.previewThemeId === themeId) {
      this.previewThemeId = undefined;
    }
    return true;
  }

  importThemeJson(rawOrObject: unknown, options?: ImportThemeOptions): ImportOutcome<PostCogThemeDefinition> {
    const result = validateThemeDefinition(rawOrObject, options);
    const rejected = (extra: PteDiagnostic[]): ImportOutcome<PostCogThemeDefinition> => ({
      accepted: false,
      diagnostics: [
        ...extra,
        createDiagnostic(
          'INVALID_IMPORT_PRESERVED_ACTIVE',
          'warning',
          '$',
          'Theme import rejected; active valid theme configuration preserved.'
        ),
      ],
    });

    if (!result.valid || !result.value) {
      return rejected(result.diagnostics);
    }
    const theme = result.value;

    if (this.trustedThemes.has(theme.id)) {
      return rejected([
        ...result.diagnostics,
        createDiagnostic(
          'THEME_ID_RESERVED',
          'error',
          '$.id',
          `Theme id "${theme.id}" belongs to a trusted theme and cannot be replaced by an import.`
        ),
      ]);
    }

    if (!this.importedThemes.has(theme.id) && this.importedThemes.size >= this.maxImportedThemes) {
      return rejected([
        ...result.diagnostics,
        createDiagnostic(
          'THEME_CATALOG_FULL',
          'error',
          '$',
          `The imported theme catalog is full (${this.maxImportedThemes}). Remove an imported theme first.`
        ),
      ]);
    }

    this.importedThemes.set(theme.id, cloneJson(theme));
    if (result.source) {
      this.importedThemeSources.set(theme.id, cloneJson(result.source));
    } else {
      this.importedThemeSources.delete(theme.id);
    }
    if (options?.activate === true) {
      this.activateTheme(theme.id);
    }
    return {
      accepted: true,
      value: cloneJson(theme),
      diagnostics: result.diagnostics,
    };
  }

  /**
   * Exports a theme. With no argument, exports the active theme, using the original imported
   * document when there is one so unknown newer-minor fields survive the round trip.
   */
  exportThemeJson(theme?: PostCogThemeDefinition): string {
    if (theme) return JSON.stringify(theme, null, 2);
    const active = this.getActiveTheme();
    const source = this.importedThemeSources.get(active.id);
    return JSON.stringify(source && this.importedThemes.has(active.id) ? source : active, null, 2);
  }

  /* ------------------------------------------------------------------------ */
  /* Profile customization                                                    */
  /* ------------------------------------------------------------------------ */

  getProfileCustomization(profileId: string): PostCogUserCustomization | undefined {
    const stored = this.profileCustomizations.get(profileId);
    return stored ? cloneJson(stored) : undefined;
  }

  /**
   * Validates and stores a profile's customization. Returns the full outcome, including
   * diagnostics. Nothing changes when validation fails or the profile id does not match.
   */
  trySetProfileCustomization(
    profileId: string,
    customization: unknown,
    limits?: InputSafetyLimits
  ): ImportOutcome<PostCogUserCustomization> {
    return this.importUserCustomizationJson(profileId, customization, limits);
  }

  /** Validated setter (PTE-AUD-031). Returns false when rejected. */
  setProfileCustomization(profileId: string, customization: PostCogUserCustomization): boolean {
    return this.trySetProfileCustomization(profileId, customization).accepted;
  }

  resetProfileCustomization(profileId: string): PostCogUserCustomization {
    const blank: PostCogUserCustomization = {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId,
      global: {},
    };
    this.profileCustomizations.set(profileId, blank);
    this.profileSources.delete(profileId);
    return cloneJson(blank);
  }

  deleteProfileCustomization(profileId: string): boolean {
    this.profileSources.delete(profileId);
    return this.profileCustomizations.delete(profileId);
  }

  importUiJson(rawOrObject: unknown, limits?: InputSafetyLimits): ImportOutcome<PostCogUiDefinition> {
    const result = validateUiDefinition(rawOrObject, limits);
    if (!result.valid || !result.value) {
      return {
        accepted: false,
        diagnostics: [
          ...result.diagnostics,
          createDiagnostic(
            'INVALID_IMPORT_PRESERVED_ACTIVE',
            'warning',
            '$',
            'Invalid UI import rejected; active valid UI configuration preserved.'
          ),
        ],
      };
    }
    this.activeUi = cloneJson(result.value);
    this.activeUiSource = result.source ? cloneJson(result.source) : undefined;
    return {
      accepted: true,
      value: cloneJson(result.value),
      diagnostics: result.diagnostics,
    };
  }

  importUserCustomizationJson(
    expectedProfileId: string,
    rawOrObject: unknown,
    limits?: InputSafetyLimits
  ): ImportOutcome<PostCogUserCustomization> {
    const result = validateUserCustomization(rawOrObject, limits);
    if (!result.valid || !result.value) {
      return {
        accepted: false,
        diagnostics: [
          ...result.diagnostics,
          createDiagnostic(
            'INVALID_IMPORT_PRESERVED_ACTIVE',
            'warning',
            '$',
            'Invalid user customization import rejected; active valid profile preferences preserved.'
          ),
        ],
      };
    }

    if (result.value.profileId !== expectedProfileId) {
      return {
        accepted: false,
        diagnostics: [
          createDiagnostic(
            'PROFILE_SCOPE_MISMATCH',
            'error',
            '$.profileId',
            `Imported customization profile "${result.value.profileId}" does not match target profile "${expectedProfileId}".`
          ),
          createDiagnostic(
            'INVALID_IMPORT_PRESERVED_ACTIVE',
            'warning',
            '$',
            'Cross-profile customization import rejected; active profile preferences preserved.'
          ),
        ],
      };
    }

    this.profileCustomizations.set(expectedProfileId, cloneJson(result.value));
    if (result.source) {
      this.profileSources.set(expectedProfileId, cloneJson(result.source));
    } else {
      this.profileSources.delete(expectedProfileId);
    }
    return {
      accepted: true,
      value: cloneJson(result.value),
      diagnostics: result.diagnostics,
    };
  }

  exportUserCustomizationJson(profileId: string): string {
    const source = this.profileSources.get(profileId);
    if (source) return JSON.stringify(source, null, 2);
    const current = this.profileCustomizations.get(profileId) ?? {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId,
      global: {},
    };
    return JSON.stringify(current, null, 2);
  }
}
