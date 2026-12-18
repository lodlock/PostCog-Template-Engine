import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createHostedContext,
  createStandaloneHostContext,
  resolveTheme,
} from '@postcog/core';
import { PostCogThemeDefinition, PostCogUserCustomization, PTE_SCHEMA_VERSION } from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..');

function loadTheme(relPath: string): PostCogThemeDefinition {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), 'utf8')) as PostCogThemeDefinition;
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value);
    }
  }
  return obj;
}

describe('Layered Theme Inheritance & Resolution', () => {
  it('enforces the 5-layer precedence without mutating source objects', () => {
    const appTheme: PostCogThemeDefinition = deepFreeze({
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'app.theme',
      name: 'App Theme',
      version: '1.0.0',
      appearances: {
        light: {
          colors: {
            accent: '#111111',
            surface: '#FAFAFA',
          },
          states: {
            focusRingWidth: 0,
          },
          motion: {
            reducedMotion: false,
          },
        },
      },
    });

    const hostTheme: PostCogThemeDefinition = deepFreeze({
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'host.theme',
      name: 'Host Theme',
      version: '1.0.0',
      appearances: {
        light: {
          colors: {
            accent: '#222222',
          },
        },
      },
    });

    const moduleTheme: PostCogThemeDefinition = deepFreeze({
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'module.theme',
      name: 'Module Theme',
      version: '1.0.0',
      appearances: {
        light: {
          colors: {
            accent: '#333333',
            canvas: '#444444', // should be blocked when only allowAccentOverride is true
          },
        },
      },
    });

    const userCustomization: PostCogUserCustomization = deepFreeze({
      schemaVersion: PTE_SCHEMA_VERSION,
      profileId: 'profile.personal',
      global: {
        colorOverrides: {
          accent: '#555555',
        },
      },
      modules: {
        'module.music': {
          colorOverrides: {
            accent: '#666666',
          },
        },
      },
    });

    const hostContext = deepFreeze(
      createHostedContext({
        hostId: 'lodnarb',
        profileId: 'profile.personal',
        appearance: 'light',
        policy: {
          allowUserThemeCustomization: true,
          allowUserColorOverrides: true,
          moduleThemePolicy: {
            allowModuleThemeOverrides: true,
            allowAccentOverride: true,
            allowSurfaceOverride: false,
          },
        },
      })
    );

    const first = resolveTheme({
      hostContext,
      applicationTheme: appTheme,
      hostTheme,
      moduleTheme,
      userCustomization,
      moduleId: 'module.music',
    });

    const second = resolveTheme({
      hostContext,
      applicationTheme: appTheme,
      hostTheme,
      moduleTheme,
      userCustomization,
      moduleId: 'module.music',
    });

    // Deterministic output
    expect(first.theme).toEqual(second.theme);
    // Module-scoped user customization wins over global user & module theme
    expect(first.theme.colors.accent).toBe('#666666');
    // App surface inherited because host/module/user didn't override surface and module canvas override was blocked
    expect(first.theme.colors.surface).toBe('#FAFAFA');
    expect(first.theme.colors.canvas).not.toBe('#444444');
    expect(
      first.diagnostics.some((d) => d.code === 'MODULE_OVERRIDE_BLOCKED_BY_HOST')
    ).toBe(true);
    // Explicit 0 and false preserved
    expect(first.theme.states.focusRingWidth).toBe(0);
    expect(first.theme.motion.reducedMotion).toBe(false);
  });

  it('blocks module overrides when host policy forbids them and allows permitted overrides', () => {
    const hostTheme = loadTheme('themes/postcog-default-dark.theme.json');
    const moduleTheme: PostCogThemeDefinition = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'module.override',
      name: 'Module Override',
      version: '1.0.0',
      appearances: {
        dark: {
          colors: {
            accent: '#EC4899',
          },
        },
      },
    };

    const blockedCtx = createHostedContext({
      hostId: 'host.strict',
      profileId: 'p1',
      appearance: 'dark',
      policy: {
        moduleThemePolicy: {
          allowModuleThemeOverrides: false,
        },
      },
    });

    const blockedResult = resolveTheme({
      hostContext: blockedCtx,
      hostTheme,
      moduleTheme,
    });
    expect(blockedResult.theme.colors.accent).toBe('#6366F1');
    expect(blockedResult.diagnostics.some((d) => d.code === 'MODULE_OVERRIDE_BLOCKED_BY_HOST')).toBe(true);

    const allowedCtx = createHostedContext({
      hostId: 'host.permissive',
      profileId: 'p1',
      appearance: 'dark',
      policy: {
        moduleThemePolicy: {
          allowModuleThemeOverrides: true,
          allowAccentOverride: true,
        },
      },
    });

    const allowedResult = resolveTheme({
      hostContext: allowedCtx,
      hostTheme,
      moduleTheme,
    });
    expect(allowedResult.theme.colors.accent).toBe('#EC4899');
  });

  it('detects theme inheritance cycles and handles null/invalid tokens safely', () => {
    const cycleA = loadTheme('fixtures/invalid/cyclic-theme-a.theme.json');
    const cycleB = loadTheme('fixtures/invalid/cyclic-theme-b.theme.json');

    const result = resolveTheme({
      hostContext: createStandaloneHostContext({ appearance: 'light' }),
      hostTheme: cycleA,
      themeCatalog: {
        [cycleA.id]: cycleA,
        [cycleB.id]: cycleB,
      },
    });

    expect(result.diagnostics.some((d) => d.code === 'THEME_INHERITANCE_CYCLE')).toBe(true);
    expect(result.theme.colors.accent).toBe('#2563EB');

    const badTokensTheme = {
      schemaVersion: PTE_SCHEMA_VERSION,
      id: 'alias.test',
      name: 'Alias Test',
      version: '1.0.0',
      appearances: {
        light: {
          colors: {
            accent: '$colors.missingToken',
            focus: '$colors.focus',
            surface: null as unknown as string,
          },
        },
      },
    };

    const aliasRes = resolveTheme({
      hostContext: createStandaloneHostContext({ appearance: 'light' }),
      applicationTheme: badTokensTheme,
    });

    expect(aliasRes.diagnostics.some((d) => d.code === 'INVALID_TOKEN_REFERENCE')).toBe(true);
    expect(aliasRes.diagnostics.some((d) => d.code === 'TOKEN_ALIAS_CYCLE')).toBe(true);
    expect(aliasRes.diagnostics.some((d) => d.code === 'NULL_VALUE_IGNORED')).toBe(true);
    // Falls back safely to valid built-in defaults
    expect(aliasRes.theme.colors.accent).toBe('#4F46E5');
    expect(aliasRes.theme.colors.surface).toBe('#FFFFFF');
  });
});
