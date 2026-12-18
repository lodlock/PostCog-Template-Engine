import {
  EXTENSION_KEY_PATTERN,
  EXTENSION_TOKEN_PATTERN,
  JSON_SCHEMA_DRAFT_2020_12,
  SEMVER_PATTERN,
  STABLE_ID_PATTERN,
} from './version';

export const POSTCOG_THEME_SCHEMA_ID = 'https://postcog.dev/schemas/1.1.0/postcog.theme.schema.json';

const colorValueSchema = {
  type: 'string',
  minLength: 3,
  maxLength: 64,
};

/** Font weight values accepted for typography tokens (PTE 1.1). */
export const PTE_FONT_WEIGHT_VALUES = ['100', '200', '300', '400', '500', '600', '700', '800', '900'] as const;

const fontWeightSchema = {
  type: 'string',
  enum: [...PTE_FONT_WEIGHT_VALUES],
};

const elevationSpecSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['shadowColor', 'shadowOpacity', 'shadowRadius', 'shadowOffsetY', 'elevation'],
  properties: {
    shadowColor: colorValueSchema,
    shadowOpacity: { type: 'number', minimum: 0, maximum: 1 },
    shadowRadius: { type: 'number', minimum: 0, maximum: 48 },
    shadowOffsetY: { type: 'number', minimum: 0, maximum: 32 },
    elevation: { type: 'number', minimum: 0, maximum: 32 },
  },
};

const componentOverrideSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    radiusKey: { type: 'string', enum: ['none', 'sm', 'md', 'lg', 'pill'] },
    borderWidthKey: { type: 'string', enum: ['none', 'thin', 'medium', 'thick'] },
    paddingKey: { type: 'string', enum: ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'xxl'] },
    elevationKey: { type: 'string', enum: ['none', 'low', 'medium', 'high'] },
  },
};

const partialAppearanceSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    extensionColors: {
      type: 'object',
      propertyNames: { type: 'string', pattern: EXTENSION_TOKEN_PATTERN },
      additionalProperties: colorValueSchema,
    },
    colors: {
      type: 'object',
      additionalProperties: false,
      properties: {
        canvas: colorValueSchema,
        surface: colorValueSchema,
        surfaceElevated: colorValueSchema,
        surfaceMuted: colorValueSchema,
        textPrimary: colorValueSchema,
        textSecondary: colorValueSchema,
        textMuted: colorValueSchema,
        textOnAccent: colorValueSchema,
        accent: colorValueSchema,
        accentMuted: colorValueSchema,
        accentPressed: colorValueSchema,
        border: colorValueSchema,
        borderStrong: colorValueSchema,
        divider: colorValueSchema,
        focus: colorValueSchema,
        success: colorValueSchema,
        successSurface: colorValueSchema,
        warning: colorValueSchema,
        warningSurface: colorValueSchema,
        danger: colorValueSchema,
        dangerSurface: colorValueSchema,
        disabledSurface: colorValueSchema,
        disabledText: colorValueSchema,
        disabledBorder: colorValueSchema,
      },
    },
    typography: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fontFamilySans: { type: 'string', minLength: 1, maxLength: 100 },
        fontFamilyMono: { type: 'string', minLength: 1, maxLength: 100 },
        scaleMultiplier: { type: 'number', minimum: 0.75, maximum: 2.0 },
        sizes: {
          type: 'object',
          additionalProperties: false,
          properties: {
            xs: { type: 'number', minimum: 8, maximum: 48 },
            sm: { type: 'number', minimum: 8, maximum: 48 },
            md: { type: 'number', minimum: 10, maximum: 60 },
            lg: { type: 'number', minimum: 12, maximum: 72 },
            xl: { type: 'number', minimum: 14, maximum: 84 },
            xxl: { type: 'number', minimum: 16, maximum: 96 },
          },
        },
        lineHeights: {
          type: 'object',
          additionalProperties: false,
          properties: {
            xs: { type: 'number', minimum: 10, maximum: 64 },
            sm: { type: 'number', minimum: 10, maximum: 64 },
            md: { type: 'number', minimum: 12, maximum: 72 },
            lg: { type: 'number', minimum: 14, maximum: 84 },
            xl: { type: 'number', minimum: 16, maximum: 96 },
            xxl: { type: 'number', minimum: 18, maximum: 112 },
          },
        },
        /** 1.1: font weights per semantic role. Values are the numeric CSS / React Native weights. */
        weights: {
          type: 'object',
          additionalProperties: false,
          properties: {
            regular: fontWeightSchema,
            medium: fontWeightSchema,
            semibold: fontWeightSchema,
            bold: fontWeightSchema,
          },
        },
      },
    },
    spacing: {
      type: 'object',
      additionalProperties: false,
      properties: {
        none: { type: 'number', minimum: 0, maximum: 64 },
        xs: { type: 'number', minimum: 0, maximum: 64 },
        sm: { type: 'number', minimum: 0, maximum: 64 },
        md: { type: 'number', minimum: 0, maximum: 96 },
        lg: { type: 'number', minimum: 0, maximum: 128 },
        xl: { type: 'number', minimum: 0, maximum: 160 },
        xxl: { type: 'number', minimum: 0, maximum: 192 },
      },
    },
    density: { type: 'string', enum: ['compact', 'comfortable', 'spacious'] },
    borders: {
      type: 'object',
      additionalProperties: false,
      properties: {
        widths: {
          type: 'object',
          additionalProperties: false,
          properties: {
            none: { type: 'number', minimum: 0, maximum: 16 },
            thin: { type: 'number', minimum: 0, maximum: 16 },
            medium: { type: 'number', minimum: 0, maximum: 16 },
            thick: { type: 'number', minimum: 0, maximum: 16 },
          },
        },
        radii: {
          type: 'object',
          additionalProperties: false,
          properties: {
            none: { type: 'number', minimum: 0, maximum: 64 },
            sm: { type: 'number', minimum: 0, maximum: 64 },
            md: { type: 'number', minimum: 0, maximum: 64 },
            lg: { type: 'number', minimum: 0, maximum: 64 },
            pill: { type: 'number', minimum: 0, maximum: 9999 },
          },
        },
      },
    },
    elevation: {
      type: 'object',
      additionalProperties: false,
      properties: {
        none: elevationSpecSchema,
        low: elevationSpecSchema,
        medium: elevationSpecSchema,
        high: elevationSpecSchema,
      },
    },
    states: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pressedOpacity: { type: 'number', minimum: 0.1, maximum: 1 },
        disabledOpacity: { type: 'number', minimum: 0.1, maximum: 1 },
        focusRingWidth: { type: 'number', minimum: 0, maximum: 8 },
        focusRingOffset: { type: 'number', minimum: 0, maximum: 8 },
      },
    },
    motion: {
      type: 'object',
      additionalProperties: false,
      properties: {
        reducedMotion: { type: 'boolean' },
        durationFastMs: { type: 'integer', minimum: 0, maximum: 2000 },
        durationNormalMs: { type: 'integer', minimum: 0, maximum: 4000 },
      },
    },
    components: {
      type: 'object',
      additionalProperties: false,
      properties: {
        button: componentOverrideSchema,
        card: componentOverrideSchema,
        input: componentOverrideSchema,
        section: componentOverrideSchema,
        panel: componentOverrideSchema,
        tabs: componentOverrideSchema,
      },
    },
  },
};

export const POSTCOG_THEME_JSON_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: POSTCOG_THEME_SCHEMA_ID,
  title: 'PostCog Theme Definition (postcog.theme.json)',
  description: 'Semantic token theme definition supporting light/dark appearances and controlled inheritance.',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'name', 'version', 'appearances'],
  properties: {
    $schema: { type: 'string' },
    schemaVersion: { type: 'string', pattern: SEMVER_PATTERN },
    id: { type: 'string', pattern: STABLE_ID_PATTERN },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    version: { type: 'string', pattern: SEMVER_PATTERN },
    extends: { type: 'string', pattern: STABLE_ID_PATTERN },
    defaultAppearance: { type: 'string', enum: ['light', 'dark'] },
    appearances: {
      type: 'object',
      additionalProperties: false,
      properties: {
        light: partialAppearanceSchema,
        dark: partialAppearanceSchema,
      },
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
