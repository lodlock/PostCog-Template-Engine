import {
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PTE_SCHEMA_VERSION,
} from '@postcog/schemas';
import { BUILTIN_DEFAULT_THEME_DEFINITION } from './builtin-themes';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import {
  InputSafetyLimits,
} from './safety';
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

/**
 * Transactional, profile-isolated configuration store.
 * Guarantees that failed imports never overwrite currently valid configurations
 * and that profiles cannot access another profile's preferences.
 */
export class PteConfigurationStore {
  private activeUi?: PostCogUiDefinition;
  private activeTheme: PostCogThemeDefinition = BUILTIN_DEFAULT_THEME_DEFINITION;
  private readonly themeCatalog = new Map<string, PostCogThemeDefinition>([
    [BUILTIN_DEFAULT_THEME_DEFINITION.id, BUILTIN_DEFAULT_THEME_DEFINITION],
  ]);
  private readonly profileCustomizations = new Map<string, PostCogUserCustomization>();

  constructor(initial?: {
    ui?: PostCogUiDefinition;
    theme?: PostCogThemeDefinition;
    themes?: PostCogThemeDefinition[];
  }) {
    if (initial?.themes) {
      for (const theme of initial.themes) {
        this.themeCatalog.set(theme.id, theme);
      }
    }
    if (initial?.theme) {
      this.activeTheme = initial.theme;
      this.themeCatalog.set(initial.theme.id, initial.theme);
    }
    if (initial?.ui) {
      this.activeUi = initial.ui;
    }
  }

  getActiveUi(): PostCogUiDefinition | undefined {
    return this.activeUi;
  }

  getActiveTheme(): PostCogThemeDefinition {
    return this.activeTheme;
  }

  getThemeCatalogRecord(): Record<string, PostCogThemeDefinition> {
    const out: Record<string, PostCogThemeDefinition> = {};
    for (const [id, theme] of this.themeCatalog.entries()) {
      out[id] = theme;
    }
    return out;
  }

  registerTrustedTheme(theme: PostCogThemeDefinition): void {
    this.themeCatalog.set(theme.id, theme);
  }

  setActiveThemeById(themeId: string): boolean {
    const found = this.themeCatalog.get(themeId);
    if (!found) {
      return false;
    }
    this.activeTheme = found;
    return true;
  }

  getProfileCustomization(profileId: string): PostCogUserCustomization | undefined {
    return this.profileCustomizations.get(profileId);
  }

  setProfileCustomization(profileId: string, customization: PostCogUserCustomization): boolean {
    if (customization.profileId !== profileId) {
      return false;
    }
    this.profileCustomizations.set(profileId, customization);
    return true;
  }

  resetProfileCustomization(profileId: string): PostCogUserCustomization {
    const blank: PostCogUserCustomization = {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId,
      global: {},
    };
    this.profileCustomizations.set(profileId, blank);
    return blank;
  }

  resetThemeToBuiltInDefaults(): PostCogThemeDefinition {
    this.activeTheme = BUILTIN_DEFAULT_THEME_DEFINITION;
    return this.activeTheme;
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
    this.activeUi = result.value;
    return {
      accepted: true,
      value: result.value,
      diagnostics: result.diagnostics,
    };
  }

  importThemeJson(rawOrObject: unknown, limits?: InputSafetyLimits): ImportOutcome<PostCogThemeDefinition> {
    const result = validateThemeDefinition(rawOrObject, limits);
    if (!result.valid || !result.value) {
      return {
        accepted: false,
        diagnostics: [
          ...result.diagnostics,
          createDiagnostic(
            'INVALID_IMPORT_PRESERVED_ACTIVE',
            'warning',
            '$',
            'Invalid theme import rejected; active valid theme configuration preserved.'
          ),
        ],
      };
    }
    this.themeCatalog.set(result.value.id, result.value);
    this.activeTheme = result.value;
    return {
      accepted: true,
      value: result.value,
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

    this.profileCustomizations.set(expectedProfileId, result.value);
    return {
      accepted: true,
      value: result.value,
      diagnostics: result.diagnostics,
    };
  }

  exportThemeJson(theme?: PostCogThemeDefinition): string {
    return JSON.stringify(theme ?? this.activeTheme, null, 2);
  }

  exportUserCustomizationJson(profileId: string): string {
    const current = this.profileCustomizations.get(profileId) ?? {
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId,
      global: {},
    };
    return JSON.stringify(current, null, 2);
  }
}
