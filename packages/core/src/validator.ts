import { Validator, Schema } from '@cfworker/json-schema';
import {
  BUILT_IN_COMPONENT_TYPES,
  ComponentNodeSpec,
  CUSTOM_COMPONENT_TYPE_PATTERN,
  POSTCOG_HOST_CONTEXT_JSON_SCHEMA,
  POSTCOG_THEME_JSON_SCHEMA,
  POSTCOG_UI_JSON_SCHEMA,
  POSTCOG_USER_JSON_SCHEMA,
  PostCogHostContextData,
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PTE_SCHEMA_VERSION,
  PTE_SUPPORTED_FEATURES,
  SchemaValidationMode,
  checkSchemaVersionCompatibility,
} from '@postcog/schemas';
import {
  CompatibilityReport,
  normalizeDocumentForCompatibility,
  normalizeUiForCompatibility,
  PTE_DEGRADED_EXTENSION_KEY,
  PTE_UNSUPPORTED_COMPONENT_TYPE,
} from './compatibility';
import { buildEffectiveInputDefinitions, checkInputValue } from './inputs';
import { capDiagnostics, createDiagnostic, hasErrors, PteDiagnostic } from './diagnostics';
import { InputSafetyLimits, inspectUntrustedInput } from './safety';

const uiSchemaValidator = new Validator(POSTCOG_UI_JSON_SCHEMA as unknown as Schema, '2020-12', false);
const themeSchemaValidator = new Validator(POSTCOG_THEME_JSON_SCHEMA as unknown as Schema, '2020-12', false);
const userSchemaValidator = new Validator(POSTCOG_USER_JSON_SCHEMA as unknown as Schema, '2020-12', false);
const hostContextSchemaValidator = new Validator(
  POSTCOG_HOST_CONTEXT_JSON_SCHEMA as unknown as Schema,
  '2020-12',
  false
);

const BUILT_IN_SET = new Set<string>(BUILT_IN_COMPONENT_TYPES);
const CUSTOM_TYPE_REGEX = new RegExp(CUSTOM_COMPONENT_TYPE_PATTERN);

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_REGEX = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;
const COLOR_ALIAS_REGEX = /^\$colors\.([a-zA-Z0-9_]+)$/;

export const DEFAULT_MAX_COMPONENTS = 500;

export interface ValidationResult<T> {
  valid: boolean;
  /** The definition to use at runtime. In tolerant mode this is the normalized form. */
  value?: T;
  /**
   * The sanitized original as supplied, including fields this engine does not understand.
   * Persist and export this, not `value`, so newer-minor fields survive round trips.
   */
  source?: Record<string, unknown>;
  /** How the definition was validated and what tolerant mode ignored or degraded. */
  compatibility?: CompatibilityReport;
  diagnostics: PteDiagnostic[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function isValidColorTokenOrAlias(value: string): boolean {
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed) || RGB_COLOR_REGEX.test(trimmed) || COLOR_ALIAS_REGEX.test(trimmed);
}

export function isValidConcreteColor(value: string): boolean {
  const trimmed = value.trim();
  return HEX_COLOR_REGEX.test(trimmed) || RGB_COLOR_REGEX.test(trimmed);
}

function runSchemaValidator(
  validator: Validator,
  data: unknown,
  diagnostics: PteDiagnostic[]
): void {
  const result = validator.validate(data);
  if (!result.valid) {
    for (const err of result.errors) {
      diagnostics.push(
        createDiagnostic(
          'SCHEMA_VALIDATION_ERROR',
          'error',
          err.instanceLocation || '$',
          err.error
        )
      );
    }
  }
}

function checkVersion(
  obj: Record<string, unknown>,
  required: boolean,
  diagnostics: PteDiagnostic[]
): SchemaValidationMode {
  if (obj.schemaVersion === undefined && !required) {
    return 'strict';
  }
  const check = checkSchemaVersionCompatibility(obj.schemaVersion);
  if (!check.compatible) {
    diagnostics.push(
      createDiagnostic(
        'UNSUPPORTED_SCHEMA_VERSION',
        'error',
        '$.schemaVersion',
        check.reason ?? 'Unsupported schema version.'
      )
    );
  } else if (check.warning) {
    diagnostics.push(
      createDiagnostic('SCHEMA_VERSION_MINOR_NEWER', 'warning', '$.schemaVersion', check.warning)
    );
  }
  return check.mode ?? 'strict';
}

function strictReport(declared: unknown): CompatibilityReport {
  return {
    declaredVersion: typeof declared === 'string' ? declared : undefined,
    engineVersion: PTE_SCHEMA_VERSION,
    mode: 'strict',
    ignoredFields: [],
    degradedNodes: [],
  };
}

const customPropsValidators = new WeakMap<object, Validator>();

function validateCustomProps(
  node: ComponentNodeSpec,
  path: string,
  options: ValidateUiOptions | undefined,
  diagnostics: PteDiagnostic[]
): void {
  if (node.customProps === undefined) return;
  if (BUILT_IN_SET.has(node.type) || node.type === PTE_UNSUPPORTED_COMPONENT_TYPE) {
    diagnostics.push(
      createDiagnostic(
        'CUSTOM_PROPS_NOT_ALLOWED',
        'error',
        `${path}.customProps`,
        `customProps are only allowed on namespaced custom component types, not "${node.type}".`
      )
    );
    return;
  }
  const schema = options?.componentPropSchemas && Object.prototype.hasOwnProperty.call(options.componentPropSchemas, node.type)
    ? options.componentPropSchemas[node.type]
    : undefined;
  if (!schema) {
    diagnostics.push(
      createDiagnostic(
        'CUSTOM_PROPS_UNVERIFIED',
        'warning',
        `${path}.customProps`,
        `No property schema is registered for "${node.type}"; customProps are passed through as untrusted data.`
      )
    );
    return;
  }
  let validator = customPropsValidators.get(schema);
  if (!validator) {
    validator = new Validator(schema as Schema, '2020-12', false);
    customPropsValidators.set(schema, validator);
  }
  const result = validator.validate(node.customProps);
  if (!result.valid) {
    for (const err of result.errors.slice(0, 10)) {
      // Report location and keyword only; never echo the offending value.
      diagnostics.push(
        createDiagnostic(
          'CUSTOM_PROPS_INVALID',
          'error',
          `${path}.customProps${(err.instanceLocation || '#').replace(/^#/, '').replace(/\//g, '.')}`,
          `customProps violate the registered "${err.keyword}" constraint for "${node.type}".`
        )
      );
    }
  }
}

function checkRequiredCapabilitiesOfDefinition(
  ui: PostCogUiDefinition,
  options: ValidateUiOptions | undefined,
  diagnostics: PteDiagnostic[]
): void {
  const supportedFeatures = new Set<string>(PTE_SUPPORTED_FEATURES);
  for (const [idx, feature] of (ui.requiredFeatures ?? []).entries()) {
    if (!supportedFeatures.has(feature)) {
      diagnostics.push(
        createDiagnostic(
          'REQUIRED_FEATURE_UNSUPPORTED',
          'error',
          `$.requiredFeatures[${idx}]`,
          `Required engine feature "${feature}" is not supported by engine ${PTE_SCHEMA_VERSION}.`
        )
      );
    }
  }
  const supportedExtensions = new Set(options?.supportedExtensions ?? []);
  for (const [idx, ns] of (ui.requiredExtensions ?? []).entries()) {
    if (!supportedExtensions.has(ns)) {
      diagnostics.push(
        createDiagnostic(
          'REQUIRED_EXTENSION_UNSUPPORTED',
          'error',
          `$.requiredExtensions[${idx}]`,
          `Required extension namespace "${ns}" is not supported by this host.`
        )
      );
    }
  }
}

const FIELD_SEMANTIC_KEYS = [
  'required',
  'hiddenValuePolicy',
  'min',
  'max',
  'step',
  'minLength',
  'maxLength',
  'options',
  'optionsSource',
  'sensitive',
] as const;

function hasDegradedMarker(node: ComponentNodeSpec): boolean {
  const ext = node.extensions as Record<string, unknown> | undefined;
  return !!ext && Object.prototype.hasOwnProperty.call(ext, PTE_DEGRADED_EXTENSION_KEY);
}

function inspectInputDefinitions(ui: PostCogUiDefinition, diagnostics: PteDiagnostic[]): void {
  for (const [key, def] of Object.entries(ui.inputs ?? {})) {
    const path = `$.inputs.${key}`;
    if (def.min !== undefined && def.max !== undefined && def.min > def.max) {
      diagnostics.push(createDiagnostic('INVALID_INPUT_DEFINITION', 'error', path, `"${key}" has min greater than max.`));
    }
    if ((def.type === 'option' || def.type === 'option-list') && !def.options && !def.optionsSource) {
      diagnostics.push(
        createDiagnostic('INVALID_INPUT_DEFINITION', 'error', path, `"${key}" is an option input without options or optionsSource.`)
      );
    }
    if (def.default !== undefined) {
      const effective = buildEffectiveInputDefinitions({ ...ui, inputs: { [key]: def } }, new Map()).get(key);
      // Runtime option sources are unknown at validation time; skip option checks for them.
      if (effective && !effective.optionsSource) {
        const problems = checkInputValue({ ...effective, required: false }, def.default, key);
        if (problems.length > 0) {
          diagnostics.push(
            createDiagnostic('INVALID_INPUT_DEFINITION', 'error', `${path}.default`, `The default of "${key}" does not satisfy its definition.`)
          );
        }
      }
    }
  }
}

function inspectUiSemantics(
  ui: PostCogUiDefinition,
  maxComponents: number,
  diagnostics: PteDiagnostic[],
  options?: ValidateUiOptions
): void {
  const tabItemRefs: Array<{ screenId: string; path: string; id: string }> = [];
  inspectInputDefinitions(ui, diagnostics);
  const seenIds = new Set<string>();
  const screenIds = new Set<string>();
  let totalComponents = 0;

  const registerId = (id: string, path: string): void => {
    if (seenIds.has(id)) {
      diagnostics.push(
        createDiagnostic(
          'DUPLICATE_IDENTIFIER',
          'error',
          path,
          `Duplicate stable identifier "${id}".`
        )
      );
      return;
    }
    seenIds.add(id);
  };

  if (ui.shell) {
    registerId(ui.shell.id, '$.shell.id');
    for (const [idx, headerAction] of (ui.shell.headerActions ?? []).entries()) {
      registerId(headerAction.id, `$.shell.headerActions[${idx}].id`);
    }
  }

  for (const [idx, group] of (ui.navigation?.groups ?? []).entries()) {
    registerId(group.id, `$.navigation.groups[${idx}].id`);
  }
  for (const [idx, tab] of (ui.navigation?.tabs ?? []).entries()) {
    registerId(tab.id, `$.navigation.tabs[${idx}].id`);
  }

  const visitComponent = (node: ComponentNodeSpec, path: string): void => {
    totalComponents += 1;
    if (totalComponents > maxComponents) {
      if (totalComponents === maxComponents + 1) {
        diagnostics.push(
          createDiagnostic(
            'MAX_COMPONENTS_EXCEEDED',
            'error',
            path,
            `Component node count exceeds maximum allowed (${maxComponents}).`
          )
        );
      }
      return;
    }

    registerId(node.id, `${path}.id`);

    validateCustomProps(node, path, options, diagnostics);
    if (node.customization?.optional !== undefined) {
      diagnostics.push(
        createDiagnostic(
          'DEPRECATED_FIELD',
          'warning',
          `${path}.customization.optional`,
          'customization.optional is deprecated; use customization.hideable (treated as an alias when hideable is absent).'
        )
      );
    }
    if (node.type.startsWith('pte:') && !hasDegradedMarker(node)) {
      diagnostics.push(
        createDiagnostic(
          'INVALID_COMPONENT_TYPE',
          'error',
          `${path}.type`,
          `The "pte:" namespace is reserved for the engine and cannot be authored ("${node.type}").`
        )
      );
    }
    const boundKey = node.field?.stateKey;
    if (boundKey && ui.inputs && Object.prototype.hasOwnProperty.call(ui.inputs, boundKey)) {
      const ignored = FIELD_SEMANTIC_KEYS.filter((k) => node.field && (node.field as unknown as Record<string, unknown>)[k] !== undefined);
      if (ignored.length > 0) {
        diagnostics.push(
          createDiagnostic(
            'INPUT_FIELD_CONSTRAINT_IGNORED',
            'warning',
            `${path}.field`,
            `"${boundKey}" is declared in "inputs", which is authoritative; field ${ignored.join(', ')} on this node are ignored.`
          )
        );
      }
    }
    for (const [idx, item] of (node.props?.tabItems ?? []).entries()) {
      tabItemRefs.push({ screenId: item.screenId, path: `${path}.props.tabItems[${idx}].screenId`, id: item.id });
    }

    if (!BUILT_IN_SET.has(node.type) && !CUSTOM_TYPE_REGEX.test(node.type)) {
      diagnostics.push(
        createDiagnostic(
          'INVALID_COMPONENT_TYPE',
          'error',
          `${path}.type`,
          `Component type "${node.type}" is neither a built-in type nor a valid namespaced custom type (namespace:component).`
        )
      );
    }

    for (const [idx, child] of (node.children ?? []).entries()) {
      visitComponent(child, `${path}.children[${idx}]`);
    }
  };

  for (const [screenIdx, screen] of ui.screens.entries()) {
    const screenPath = `$.screens[${screenIdx}]`;
    registerId(screen.id, `${screenPath}.id`);
    screenIds.add(screen.id);
    for (const [childIdx, child] of screen.children.entries()) {
      visitComponent(child, `${screenPath}.children[${childIdx}]`);
    }
  }

  if (ui.defaults?.defaultScreenId && !screenIds.has(ui.defaults.defaultScreenId)) {
    diagnostics.push(
      createDiagnostic(
        'INVALID_SCREEN_REFERENCE',
        'error',
        '$.defaults.defaultScreenId',
        `defaultScreenId "${ui.defaults.defaultScreenId}" does not match any screen id.`
      )
    );
  }

  for (const [idx, tab] of (ui.navigation?.tabs ?? []).entries()) {
    if (!screenIds.has(tab.screenId)) {
      diagnostics.push(
        createDiagnostic(
          'INVALID_SCREEN_REFERENCE',
          'error',
          `$.navigation.tabs[${idx}].screenId`,
          `Tab "${tab.id}" references unknown screen "${tab.screenId}".`
        )
      );
    }
  }

  for (const ref of tabItemRefs) {
    if (!screenIds.has(ref.screenId)) {
      diagnostics.push(
        createDiagnostic(
          'INVALID_SCREEN_REFERENCE',
          'error',
          ref.path,
          `Tab item "${ref.id}" references unknown screen "${ref.screenId}".`
        )
      );
    }
  }

  for (const [gIdx, group] of (ui.navigation?.groups ?? []).entries()) {
    for (const [sIdx, screenId] of group.screenIds.entries()) {
      if (!screenIds.has(screenId)) {
        diagnostics.push(
          createDiagnostic(
            'INVALID_SCREEN_REFERENCE',
            'error',
            `$.navigation.groups[${gIdx}].screenIds[${sIdx}]`,
            `Navigation group "${group.id}" references unknown screen "${screenId}".`
          )
        );
      }
    }
  }
}

function inspectThemeSemantics(theme: PostCogThemeDefinition, diagnostics: PteDiagnostic[]): void {
  for (const appearanceKey of ['light', 'dark'] as const) {
    const appearance = theme.appearances?.[appearanceKey];
    if (!appearance) continue;

    if (appearance.colors) {
      for (const [tokenName, tokenValue] of Object.entries(appearance.colors)) {
        if (typeof tokenValue === 'string' && !isValidColorTokenOrAlias(tokenValue)) {
          diagnostics.push(
            createDiagnostic(
              'INVALID_COLOR_VALUE',
              'error',
              `$.appearances.${appearanceKey}.colors.${tokenName}`,
              `Invalid color or token alias "${tokenValue}". Expected hex, rgb(a), or $colors.<token>.`
            )
          );
        }
      }
    }

    if (appearance.elevation) {
      for (const [level, spec] of Object.entries(appearance.elevation)) {
        if (spec && typeof spec.shadowColor === 'string' && !isValidColorTokenOrAlias(spec.shadowColor)) {
          diagnostics.push(
            createDiagnostic(
              'INVALID_COLOR_VALUE',
              'error',
              `$.appearances.${appearanceKey}.elevation.${level}.shadowColor`,
              `Invalid shadowColor "${spec.shadowColor}".`
            )
          );
        }
      }
    }
  }
}

function inspectUserSemantics(user: PostCogUserCustomization, diagnostics: PteDiagnostic[]): void {
  const scopes: Array<readonly [string, typeof user.global]> = [
    ['$.global', user.global] as const,
    ...Object.entries(user.applications ?? {}).map(([k, v]) => [`$.applications.${k}`, v] as const),
    ...Object.entries(user.modules ?? {}).map(([k, v]) => [`$.modules.${k}`, v] as const),
  ];

  for (const [scopePath, scope] of scopes) {
    if (!scope?.colorOverrides) continue;
    for (const [key, val] of Object.entries(scope.colorOverrides)) {
      if (typeof val === 'string' && !isValidConcreteColor(val)) {
        diagnostics.push(
          createDiagnostic(
            'INVALID_COLOR_VALUE',
            'error',
            `${scopePath}.colorOverrides.${key}`,
            `Invalid user override color "${val}". Expected concrete hex or rgb(a) color.`
          )
        );
      }
    }
  }
}

export interface ValidateUiOptions extends InputSafetyLimits {
  maxComponents?: number;
  /** Extension namespaces the host supports; checked against `requiredExtensions`. */
  supportedExtensions?: string[];
  /** JSON Schemas (Draft 2020-12) for custom component `customProps`, keyed by component type. */
  componentPropSchemas?: Record<string, object>;
}

/**
 * Counts component nodes on the raw (sanitized, not yet schema-checked) structure, so an
 * oversized definition is rejected before the comparatively expensive schema pass
 * (PTE-AUD-026). Tolerates malformed shapes; the schema pass reports those.
 */
function countComponentsPrecheck(data: Record<string, unknown>, limit: number): number {
  let count = 0;
  const stack: unknown[] = [];
  const screens = Array.isArray(data.screens) ? data.screens : [];
  for (const screen of screens) {
    if (screen && typeof screen === 'object' && Array.isArray((screen as Record<string, unknown>).children)) {
      stack.push(...((screen as Record<string, unknown>).children as unknown[]));
    }
  }
  while (stack.length > 0 && count <= limit) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    count += 1;
    const children = (node as Record<string, unknown>).children;
    if (Array.isArray(children)) {
      stack.push(...children);
    }
  }
  return count;
}

export function validateUiDefinition(
  rawOrObject: unknown,
  options?: ValidateUiOptions
): ValidationResult<PostCogUiDefinition> {
  const safety = inspectUntrustedInput<Record<string, unknown>>(rawOrObject, options);
  const diagnostics: PteDiagnostic[] = [...safety.diagnostics];
  if (!safety.ok || !safety.sanitized) {
    return { valid: false, diagnostics };
  }

  const mode = checkVersion(safety.sanitized, true, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  const maxComponents = options?.maxComponents ?? DEFAULT_MAX_COMPONENTS;
  if (countComponentsPrecheck(safety.sanitized, maxComponents) > maxComponents) {
    diagnostics.push(
      createDiagnostic(
        'MAX_COMPONENTS_EXCEEDED',
        'error',
        '$.screens',
        `Component node count exceeds maximum allowed (${maxComponents}).`
      )
    );
    return { valid: false, diagnostics };
  }

  const source = cloneJson(safety.sanitized);
  let candidate: Record<string, unknown> = safety.sanitized;
  let compatibility = strictReport(safety.sanitized.schemaVersion);
  if (mode === 'tolerant') {
    const normalized = normalizeUiForCompatibility(
      safety.sanitized,
      POSTCOG_UI_JSON_SCHEMA,
      typeof safety.sanitized.schemaVersion === 'string' ? safety.sanitized.schemaVersion : undefined
    );
    candidate = normalized.value;
    compatibility = normalized.report;
    diagnostics.push(...normalized.diagnostics);
  }

  runSchemaValidator(uiSchemaValidator, candidate, diagnostics);
  if (!hasErrors(diagnostics)) {
    const ui = candidate as unknown as PostCogUiDefinition;
    checkRequiredCapabilitiesOfDefinition(ui, options, diagnostics);
    inspectUiSemantics(ui, maxComponents, diagnostics, options);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (candidate as unknown as PostCogUiDefinition) : undefined,
    source: valid ? source : undefined,
    compatibility,
    diagnostics: capDiagnostics(diagnostics, options?.maxDiagnostics),
  };
}

function prepareCandidate(
  sanitized: Record<string, unknown>,
  mode: SchemaValidationMode,
  schema: object,
  diagnostics: PteDiagnostic[]
): { candidate: Record<string, unknown>; source: Record<string, unknown>; compatibility: CompatibilityReport } {
  const source = cloneJson(sanitized);
  if (mode !== 'tolerant') {
    return { candidate: sanitized, source, compatibility: strictReport(sanitized.schemaVersion) };
  }
  const normalized = normalizeDocumentForCompatibility(
    sanitized,
    schema,
    typeof sanitized.schemaVersion === 'string' ? sanitized.schemaVersion : undefined
  );
  diagnostics.push(...normalized.diagnostics);
  return { candidate: normalized.value, source, compatibility: normalized.report };
}

export function validateThemeDefinition(
  rawOrObject: unknown,
  limits?: InputSafetyLimits
): ValidationResult<PostCogThemeDefinition> {
  const safety = inspectUntrustedInput<Record<string, unknown>>(rawOrObject, limits);
  const diagnostics: PteDiagnostic[] = [...safety.diagnostics];
  if (!safety.ok || !safety.sanitized) {
    return { valid: false, diagnostics };
  }

  const mode = checkVersion(safety.sanitized, true, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  const { candidate, source, compatibility } = prepareCandidate(safety.sanitized, mode, POSTCOG_THEME_JSON_SCHEMA, diagnostics);
  runSchemaValidator(themeSchemaValidator, candidate, diagnostics);
  if (!hasErrors(diagnostics)) {
    inspectThemeSemantics(candidate as unknown as PostCogThemeDefinition, diagnostics);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (candidate as unknown as PostCogThemeDefinition) : undefined,
    source: valid ? source : undefined,
    compatibility,
    diagnostics: capDiagnostics(diagnostics, limits?.maxDiagnostics),
  };
}

export function validateUserCustomization(
  rawOrObject: unknown,
  limits?: InputSafetyLimits
): ValidationResult<PostCogUserCustomization> {
  const safety = inspectUntrustedInput<Record<string, unknown>>(rawOrObject, limits);
  const diagnostics: PteDiagnostic[] = [...safety.diagnostics];
  if (!safety.ok || !safety.sanitized) {
    return { valid: false, diagnostics };
  }

  const mode = checkVersion(safety.sanitized, true, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  const { candidate, source, compatibility } = prepareCandidate(safety.sanitized, mode, POSTCOG_USER_JSON_SCHEMA, diagnostics);
  runSchemaValidator(userSchemaValidator, candidate, diagnostics);
  if (!hasErrors(diagnostics)) {
    inspectUserSemantics(candidate as unknown as PostCogUserCustomization, diagnostics);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (candidate as unknown as PostCogUserCustomization) : undefined,
    source: valid ? source : undefined,
    compatibility,
    diagnostics: capDiagnostics(diagnostics, limits?.maxDiagnostics),
  };
}

export function validateHostContext(
  rawOrObject: unknown,
  limits?: InputSafetyLimits
): ValidationResult<PostCogHostContextData> {
  const safety = inspectUntrustedInput<Record<string, unknown>>(rawOrObject, limits);
  const diagnostics: PteDiagnostic[] = [...safety.diagnostics];
  if (!safety.ok || !safety.sanitized) {
    return { valid: false, diagnostics };
  }

  const mode = checkVersion(safety.sanitized, false, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  const { candidate, source, compatibility } = prepareCandidate(
    safety.sanitized,
    mode,
    POSTCOG_HOST_CONTEXT_JSON_SCHEMA,
    diagnostics
  );
  runSchemaValidator(hostContextSchemaValidator, candidate, diagnostics);
  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (candidate as unknown as PostCogHostContextData) : undefined,
    source: valid ? source : undefined,
    compatibility,
    diagnostics: capDiagnostics(diagnostics, limits?.maxDiagnostics),
  };
}
