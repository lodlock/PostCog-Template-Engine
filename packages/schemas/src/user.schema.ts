import {
  EXTENSION_KEY_PATTERN,
  JSON_SCHEMA_DRAFT_2020_12,
  SEMVER_PATTERN,
  STABLE_ID_PATTERN,
} from './version';

export const POSTCOG_USER_SCHEMA_ID = 'https://postcog.dev/schemas/1.1.0/postcog.user.schema.json';

const colorValueSchema = {
  type: 'string',
  minLength: 3,
  maxLength: 64,
};

const scopePreferencesSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    themeMode: { type: 'string', enum: ['inherit', 'override', 'explicit'] },
    activeThemeId: { type: 'string', pattern: STABLE_ID_PATTERN },
    appearance: { type: 'string', enum: ['light', 'dark'] },
    density: { type: 'string', enum: ['compact', 'comfortable', 'spacious'] },
    presentationMode: { type: 'string', enum: ['basic', 'standard', 'advanced'] },
    defaultLandingScreenId: { type: 'string', pattern: STABLE_ID_PATTERN },
    reducedMotion: { type: 'boolean' },
    colorOverrides: {
      type: 'object',
      additionalProperties: false,
      properties: {
        accent: colorValueSchema,
        accentMuted: colorValueSchema,
        accentPressed: colorValueSchema,
        focus: colorValueSchema,
        surface: colorValueSchema,
        canvas: colorValueSchema,
      },
    },
    typography: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scaleMultiplier: { type: 'number', minimum: 0.75, maximum: 2.0 },
      },
    },
    componentStyling: {
      type: 'object',
      additionalProperties: false,
      properties: {
        cornerStyle: { type: 'string', enum: ['sharp', 'rounded', 'pill'] },
      },
    },
    hiddenNodeIds: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    shownNodeIds: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    collapsedPanelIds: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    expandedPanelIds: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    sectionOrder: {
      type: 'object',
      propertyNames: { type: 'string', pattern: STABLE_ID_PATTERN },
      additionalProperties: {
        type: 'array',
        items: { type: 'string', pattern: STABLE_ID_PATTERN },
        uniqueItems: true,
      },
    },
    navigationPreferences: {
      type: 'object',
      additionalProperties: false,
      properties: {
        preferredTabId: { type: 'string', pattern: STABLE_ID_PATTERN },
        collapsedGroupIds: {
          type: 'array',
          items: { type: 'string', pattern: STABLE_ID_PATTERN },
          uniqueItems: true,
        },
      },
    },
  },
};

export const POSTCOG_USER_JSON_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: POSTCOG_USER_SCHEMA_ID,
  title: 'PostCog User Customization (postcog.user.json)',
  description: 'Profile-scoped user presentation and theme overrides kept separate from shipped app manifests.',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'profileId'],
  properties: {
    $schema: { type: 'string' },
    schemaVersion: { type: 'string', pattern: SEMVER_PATTERN },
    profileId: { type: 'string', pattern: STABLE_ID_PATTERN },
    updatedAt: { type: 'string', maxLength: 64 },
    global: scopePreferencesSchema,
    applications: {
      type: 'object',
      propertyNames: { type: 'string', pattern: STABLE_ID_PATTERN },
      additionalProperties: scopePreferencesSchema,
    },
    modules: {
      type: 'object',
      propertyNames: { type: 'string', pattern: STABLE_ID_PATTERN },
      additionalProperties: scopePreferencesSchema,
    },
    extensions: {
      type: 'object',
      propertyNames: {
        type: 'string',
        pattern: EXTENSION_KEY_PATTERN,
      },
      additionalProperties: true,
    },
  },
} as const;
