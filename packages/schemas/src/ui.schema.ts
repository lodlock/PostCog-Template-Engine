import {
  BUILT_IN_COMPONENT_TYPES,
} from './types';
import {
  CUSTOM_COMPONENT_TYPE_PATTERN,
  EXTENSION_KEY_PATTERN,
  JSON_SCHEMA_DRAFT_2020_12,
  SEMVER_PATTERN,
  STABLE_ID_PATTERN,
} from './version';

export const POSTCOG_UI_SCHEMA_ID = 'https://postcog.dev/schemas/1.0.0/postcog.ui.schema.json';

const jsonPrimitiveSchema = {
  type: ['string', 'number', 'boolean', 'null'],
};

const extensionsSchema = {
  type: 'object',
  propertyNames: {
    type: 'string',
    pattern: EXTENSION_KEY_PATTERN,
  },
  additionalProperties: true,
};

export const POSTCOG_UI_JSON_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: POSTCOG_UI_SCHEMA_ID,
  title: 'PostCog UI Definition (postcog.ui.json)',
  description: 'Declarative presentation schema for standalone applications and hostable modules.',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'kind', 'title', 'version', 'screens'],
  properties: {
    $schema: { type: 'string' },
    schemaVersion: { type: 'string', pattern: SEMVER_PATTERN },
    id: { type: 'string', pattern: STABLE_ID_PATTERN },
    kind: { type: 'string', enum: ['application', 'module', 'hybrid'] },
    appId: { type: 'string', pattern: STABLE_ID_PATTERN },
    moduleId: { type: 'string', pattern: STABLE_ID_PATTERN },
    title: { type: 'string', minLength: 1, maxLength: 160 },
    description: { type: 'string', maxLength: 500 },
    version: { type: 'string', pattern: SEMVER_PATTERN },
    requiredCapabilities: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    optionalCapabilities: {
      type: 'array',
      items: { type: 'string', pattern: STABLE_ID_PATTERN },
      uniqueItems: true,
    },
    defaults: {
      type: 'object',
      additionalProperties: false,
      required: ['defaultScreenId'],
      properties: {
        defaultScreenId: { type: 'string', pattern: STABLE_ID_PATTERN },
        presentationMode: { type: 'string', enum: ['basic', 'standard', 'advanced'] },
        themeId: { type: 'string', pattern: STABLE_ID_PATTERN },
        stateDefaults: {
          type: 'object',
          additionalProperties: {
            anyOf: [
              jsonPrimitiveSchema,
              { type: 'array', items: jsonPrimitiveSchema },
            ],
          },
        },
      },
    },
    customizationPolicy: {
      type: 'object',
      additionalProperties: false,
      properties: {
        allowThemeOverride: { type: 'boolean' },
        allowDensityOverride: { type: 'boolean' },
        allowModeSwitch: { type: 'boolean' },
        allowSectionReordering: { type: 'boolean' },
      },
    },
    shell: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'title'],
      properties: {
        id: { type: 'string', pattern: STABLE_ID_PATTERN },
        title: { type: 'string', minLength: 1, maxLength: 160 },
        subtitle: { type: 'string', maxLength: 240 },
        navigationStyle: { type: 'string', enum: ['tabs', 'segmented', 'none'] },
        headerActions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label', 'action'],
            properties: {
              id: { type: 'string', pattern: STABLE_ID_PATTERN },
              label: { type: 'string', minLength: 1, maxLength: 60 },
              variant: { type: 'string', enum: ['primary', 'secondary', 'danger', 'ghost'] },
              action: { $ref: '#/$defs/ActionBinding' },
            },
          },
        },
      },
    },
    navigation: {
      type: 'object',
      additionalProperties: false,
      properties: {
        groups: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label', 'screenIds'],
            properties: {
              id: { type: 'string', pattern: STABLE_ID_PATTERN },
              label: { type: 'string', minLength: 1, maxLength: 80 },
              presentationLevel: { type: 'string', enum: ['always', 'basic', 'standard', 'advanced'] },
              screenIds: {
                type: 'array',
                minItems: 1,
                items: { type: 'string', pattern: STABLE_ID_PATTERN },
              },
            },
          },
        },
        tabs: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', 'label', 'screenId'],
            properties: {
              id: { type: 'string', pattern: STABLE_ID_PATTERN },
              label: { type: 'string', minLength: 1, maxLength: 60 },
              screenId: { type: 'string', pattern: STABLE_ID_PATTERN },
              badgeBinding: { type: 'string', pattern: STABLE_ID_PATTERN },
              presentationLevel: { type: 'string', enum: ['always', 'basic', 'standard', 'advanced'] },
            },
          },
        },
      },
    },
    screens: {
      type: 'array',
      minItems: 1,
      items: { $ref: '#/$defs/ScreenNode' },
    },
    extensions: extensionsSchema,
  },
  $defs: {
    VisibilityCondition: {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'stateKey', 'value'],
          properties: {
            kind: { const: 'equals' },
            stateKey: { type: 'string', pattern: STABLE_ID_PATTERN },
            value: jsonPrimitiveSchema,
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'stateKey', 'value'],
          properties: {
            kind: { const: 'notEquals' },
            stateKey: { type: 'string', pattern: STABLE_ID_PATTERN },
            value: jsonPrimitiveSchema,
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'stateKey', 'values'],
          properties: {
            kind: { const: 'in' },
            stateKey: { type: 'string', pattern: STABLE_ID_PATTERN },
            values: { type: 'array', minItems: 1, items: jsonPrimitiveSchema },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'stateKey'],
          properties: {
            kind: { enum: ['truthy', 'falsy'] },
            stateKey: { type: 'string', pattern: STABLE_ID_PATTERN },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'capability'],
          properties: {
            kind: { const: 'capability' },
            capability: { type: 'string', pattern: STABLE_ID_PATTERN },
            requireAuthorized: { type: 'boolean' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'conditions'],
          properties: {
            kind: { enum: ['and', 'or'] },
            conditions: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/$defs/VisibilityCondition' },
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'condition'],
          properties: {
            kind: { const: 'not' },
            condition: { $ref: '#/$defs/VisibilityCondition' },
          },
        },
      ],
    },
    ActionBinding: {
      type: 'object',
      additionalProperties: false,
      required: ['actionId'],
      properties: {
        actionId: { type: 'string', pattern: STABLE_ID_PATTERN },
        requiredCapabilities: {
          type: 'array',
          items: { type: 'string', pattern: STABLE_ID_PATTERN },
        },
        validateScreenBeforeDispatch: { type: 'boolean' },
        confirmationRequired: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'message'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 120 },
            message: { type: 'string', minLength: 1, maxLength: 400 },
          },
        },
        staticParams: {
          type: 'object',
          additionalProperties: jsonPrimitiveSchema,
        },
      },
    },
    FieldBinding: {
      type: 'object',
      additionalProperties: false,
      required: ['stateKey'],
      properties: {
        stateKey: { type: 'string', pattern: STABLE_ID_PATTERN },
        required: { type: 'boolean' },
        hiddenValuePolicy: {
          type: 'string',
          enum: [
            'preserve-and-validate',
            'preserve-skip-optional',
            'use-default-when-hidden',
            'omit-when-hidden',
          ],
        },
        min: { type: 'number' },
        max: { type: 'number' },
        step: { type: 'number', exclusiveMinimum: 0 },
        minLength: { type: 'integer', minimum: 0 },
        maxLength: { type: 'integer', minimum: 1 },
        sensitive: { type: 'boolean' },
        options: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['value', 'label'],
            properties: {
              value: { type: 'string', minLength: 1 },
              label: { type: 'string', minLength: 1 },
              description: { type: 'string' },
            },
          },
        },
      },
    },
    AccessibilityMetadata: {
      type: 'object',
      additionalProperties: false,
      properties: {
        label: { type: 'string', maxLength: 200 },
        hint: { type: 'string', maxLength: 300 },
        role: {
          type: 'string',
          enum: [
            'none',
            'text',
            'header',
            'button',
            'switch',
            'adjustable',
            'combobox',
            'tab',
            'tablist',
            'summary',
            'alert',
          ],
        },
        liveRegion: { type: 'string', enum: ['none', 'polite', 'assertive'] },
        headingLevel: { type: 'integer', enum: [1, 2, 3, 4] },
      },
    },
    ResponsiveHints: {
      type: 'object',
      additionalProperties: false,
      properties: {
        maxContentWidth: { type: 'number', minimum: 240, maximum: 2400 },
        compactStackDirection: { type: 'string', enum: ['vertical', 'horizontal'] },
        columns: {
          type: 'object',
          additionalProperties: false,
          properties: {
            compact: { type: 'integer', minimum: 1, maximum: 4 },
            regular: { type: 'integer', minimum: 1, maximum: 6 },
            expanded: { type: 'integer', minimum: 1, maximum: 12 },
          },
        },
      },
    },
    ScreenNode: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'route', 'title', 'children'],
      properties: {
        id: { type: 'string', pattern: STABLE_ID_PATTERN },
        route: { type: 'string', pattern: '^/[a-zA-Z0-9/_-]*$' },
        title: { type: 'string', minLength: 1, maxLength: 120 },
        subtitle: { type: 'string', maxLength: 240 },
        presentationLevel: { type: 'string', enum: ['always', 'basic', 'standard', 'advanced'] },
        accessibility: { $ref: '#/$defs/AccessibilityMetadata' },
        responsive: { $ref: '#/$defs/ResponsiveHints' },
        children: {
          type: 'array',
          items: { $ref: '#/$defs/ComponentNode' },
        },
        extensions: extensionsSchema,
      },
    },
    ComponentNode: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'type'],
      properties: {
        id: { type: 'string', pattern: STABLE_ID_PATTERN },
        type: {
          anyOf: [
            { type: 'string', enum: [...BUILT_IN_COMPONENT_TYPES] },
            { type: 'string', pattern: CUSTOM_COMPONENT_TYPE_PATTERN },
          ],
        },
        presentationLevel: { type: 'string', enum: ['always', 'basic', 'standard', 'advanced'] },
        visibleInModes: {
          type: 'array',
          items: { type: 'string', enum: ['basic', 'standard', 'advanced'] },
        },
        visibility: { $ref: '#/$defs/VisibilityCondition' },
        enabledWhen: { $ref: '#/$defs/VisibilityCondition' },
        requiredCapabilities: {
          type: 'array',
          items: { type: 'string', pattern: STABLE_ID_PATTERN },
        },
        customization: {
          type: 'object',
          additionalProperties: false,
          properties: {
            optional: { type: 'boolean' },
            hideable: { type: 'boolean' },
            collapsible: { type: 'boolean' },
            defaultCollapsed: { type: 'boolean' },
            reorderable: { type: 'boolean' },
            protectedReason: {
              type: 'string',
              enum: ['required-control', 'critical-status', 'accessibility', 'security-notice'],
            },
          },
        },
        field: { $ref: '#/$defs/FieldBinding' },
        action: { $ref: '#/$defs/ActionBinding' },
        styleRefs: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tone: {
              type: 'string',
              enum: ['default', 'secondary', 'muted', 'accent', 'success', 'warning', 'danger'],
            },
            surface: {
              type: 'string',
              enum: [
                'canvas',
                'surface',
                'surfaceElevated',
                'surfaceMuted',
                'accentMuted',
                'successSurface',
                'warningSurface',
                'dangerSurface',
              ],
            },
            padding: { type: 'string', enum: ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'xxl'] },
            gap: { type: 'string', enum: ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'xxl'] },
            align: { type: 'string', enum: ['start', 'center', 'end', 'stretch'] },
            justify: { type: 'string', enum: ['start', 'center', 'end', 'space-between'] },
            wrap: { type: 'boolean' },
            flex: { type: 'number', minimum: 0, maximum: 12 },
          },
        },
        responsive: { $ref: '#/$defs/ResponsiveHints' },
        accessibility: { $ref: '#/$defs/AccessibilityMetadata' },
        props: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string', maxLength: 160 },
            text: { type: 'string', maxLength: 2000 },
            textBinding: { type: 'string', pattern: STABLE_ID_PATTERN },
            placeholder: { type: 'string', maxLength: 240 },
            helperText: { type: 'string', maxLength: 400 },
            variant: { type: 'string', enum: ['primary', 'secondary', 'danger', 'ghost'] },
            statusTone: { type: 'string', enum: ['idle', 'running', 'success', 'warning', 'danger'] },
            statusToneBinding: { type: 'string', pattern: STABLE_ID_PATTERN },
            unit: { type: 'string', maxLength: 24 },
            rows: { type: 'integer', minimum: 1, maximum: 20 },
            tabItems: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'label', 'screenId'],
                properties: {
                  id: { type: 'string', pattern: STABLE_ID_PATTERN },
                  label: { type: 'string', minLength: 1, maxLength: 60 },
                  screenId: { type: 'string', pattern: STABLE_ID_PATTERN },
                },
              },
            },
          },
        },
        children: {
          type: 'array',
          items: { $ref: '#/$defs/ComponentNode' },
        },
        extensions: extensionsSchema,
      },
    },
  },
} as const;
