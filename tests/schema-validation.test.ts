import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  validateHostContext,
  validateThemeDefinition,
  validateUiDefinition,
  validateUserCustomization,
} from '@postcog/core';

const repoRoot = path.resolve(__dirname, '..');

function loadJson(relPath: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), 'utf8'));
}

describe('Schema Validation & Fixtures', () => {
  it('accepts valid UI, theme, and user templates and fixtures', () => {
    const uiTemplates = [
      'templates/music-studio.ui.json',
      'fixtures/valid/minimal-app.ui.json',
      'fixtures/valid/music-module.ui.json',
    ];
    for (const rel of uiTemplates) {
      const res = validateUiDefinition(loadJson(rel));
      expect(res.valid, `${rel} should be valid: ${JSON.stringify(res.diagnostics)}`).toBe(true);
      expect(res.value).toBeDefined();
    }

    const themeFiles = [
      'themes/postcog-default-light.theme.json',
      'themes/postcog-default-dark.theme.json',
      'themes/postcog-ocean-studio.theme.json',
      'themes/postcog-high-contrast.theme.json',
      'fixtures/valid/studio.theme.json',
    ];
    for (const rel of themeFiles) {
      const res = validateThemeDefinition(loadJson(rel));
      expect(res.valid, `${rel} should be valid: ${JSON.stringify(res.diagnostics)}`).toBe(true);
    }

    const userFiles = [
      'templates/music-studio.default-user.json',
      'fixtures/valid/profile-a.user.json',
    ];
    for (const rel of userFiles) {
      const res = validateUserCustomization(loadJson(rel));
      expect(res.valid, `${rel} should be valid: ${JSON.stringify(res.diagnostics)}`).toBe(true);
    }
  });

  it('detects duplicate identifiers across screens and components', () => {
    const res = validateUiDefinition(loadJson('fixtures/invalid/duplicate-ids.ui.json'));
    expect(res.valid).toBe(false);
    expect(res.diagnostics.some((d) => d.code === 'DUPLICATE_IDENTIFIER')).toBe(true);
  });

  it('rejects unsupported major schema versions and warns on newer minor versions', () => {
    const badMajor = validateUiDefinition(loadJson('fixtures/invalid/unsupported-version.ui.json'));
    expect(badMajor.valid).toBe(false);
    expect(badMajor.diagnostics.some((d) => d.code === 'UNSUPPORTED_SCHEMA_VERSION')).toBe(true);

    const newerMinor = validateUiDefinition({
      ...(loadJson('fixtures/valid/minimal-app.ui.json') as Record<string, unknown>),
      schemaVersion: '1.2.0',
    });
    expect(newerMinor.valid).toBe(true);
    expect(newerMinor.diagnostics.some((d) => d.code === 'SCHEMA_VERSION_MINOR_NEWER')).toBe(true);
  });

  it('rejects malformed JSON strings without crashing', () => {
    const res = validateUiDefinition('{ "schemaVersion": "1.0.0", invalid ');
    expect(res.valid).toBe(false);
    expect(res.diagnostics[0]?.code).toBe('INVALID_JSON');
  });

  it('validates host context contracts and rejects unknown fields', () => {
    const ok = validateHostContext({
      mode: 'hosted',
      profileId: 'profile.personal',
      appearance: 'dark',
      capabilities: {
        'audio.referenceInput': { supported: true, authorized: false },
      },
      policy: {
        renderModuleShell: false,
      },
    });
    expect(ok.valid).toBe(true);

    const bad = validateHostContext({
      mode: 'hosted',
      profileId: 'profile.personal',
      appearance: 'dark',
      capabilities: {},
      policy: {},
      unexpectedField: true,
    });
    expect(bad.valid).toBe(false);
    expect(bad.diagnostics.some((d) => d.code === 'SCHEMA_VALIDATION_ERROR')).toBe(true);
  });
});
