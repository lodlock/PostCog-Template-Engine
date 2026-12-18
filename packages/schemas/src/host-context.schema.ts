import {
  JSON_SCHEMA_DRAFT_2020_12,
  SEMVER_PATTERN,
  STABLE_ID_PATTERN,
} from './version';

export const POSTCOG_HOST_CONTEXT_SCHEMA_ID = 'https://postcog.dev/schemas/1.0.0/postcog.host-context.schema.json';

const colorTokenKeys = [
  'canvas',
  'surface',
  'surfaceElevated',
  'surfaceMuted',
  'textPrimary',
  'textSecondary',
  'textMuted',
  'textOnAccent',
  'accent',
  'accentMuted',
  'accentPressed',
  'border',
  'borderStrong',
  'divider',
  'focus',
  'success',
  'successSurface',
  'warning',
  'warningSurface',
  'danger',
  'dangerSurface',
  'disabledSurface',
  'disabledText',
  'disabledBorder',
] as const;

export const POSTCOG_HOST_CONTEXT_JSON_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: POSTCOG_HOST_CONTEXT_SCHEMA_ID,
  title: 'PostCog Host Integration Context',
  description: 'Generic host-supplied context describing operating mode, profile isolation, capability grants, and customization policy.',
  type: 'object',
  additionalProperties: false,
  required: ['mode', 'profileId', 'appearance', 'capabilities', 'policy'],
  properties: {
    $schema: { type: 'string' },
    schemaVersion: { type: 'string', pattern: SEMVER_PATTERN },
    mode: { type: 'string', enum: ['standalone', 'hosted'] },
    profileId: { type: 'string', pattern: STABLE_ID_PATTERN },
    hostId: { type: 'string', pattern: STABLE_ID_PATTERN },
    appearance: { type: 'string', enum: ['light', 'dark'] },
    capabilities: {
      type: 'object',
      propertyNames: { type: 'string', pattern: STABLE_ID_PATTERN },
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        required: ['supported', 'authorized'],
        properties: {
          supported: { type: 'boolean' },
          authorized: { type: 'boolean' },
          reason: { type: 'string', maxLength: 240 },
        },
      },
    },
    policy: {
      type: 'object',
      additionalProperties: false,
      properties: {
        renderModuleShell: { type: 'boolean' },
        allowUserThemeCustomization: { type: 'boolean' },
        allowUserColorOverrides: { type: 'boolean' },
        allowUserDensityOverride: { type: 'boolean' },
        allowUserModeSwitch: { type: 'boolean' },
        allowUserFieldHiding: { type: 'boolean' },
        allowUserSectionReordering: { type: 'boolean' },
        allowedActionPrefixes: {
          type: 'array',
          items: { type: 'string', pattern: '^[a-zA-Z0-9._-]+$' },
        },
        moduleThemePolicy: {
          type: 'object',
          additionalProperties: false,
          properties: {
            allowModuleThemeOverrides: { type: 'boolean' },
            allowAccentOverride: { type: 'boolean' },
            allowSurfaceOverride: { type: 'boolean' },
            allowTypographyOverride: { type: 'boolean' },
            allowSpacingOverride: { type: 'boolean' },
            allowBorderOverride: { type: 'boolean' },
            allowComponentStyleOverride: { type: 'boolean' },
            allowedColorTokens: {
              type: 'array',
              items: { type: 'string', enum: [...colorTokenKeys] },
              uniqueItems: true,
            },
          },
        },
      },
    },
  },
} as const;
