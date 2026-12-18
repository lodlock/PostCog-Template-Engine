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
  checkSchemaVersionCompatibility,
} from '@postcog/schemas';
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
  value?: T;
  diagnostics: PteDiagnostic[];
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
): void {
  if (obj.schemaVersion === undefined && !required) {
    return;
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
}

function inspectUiSemantics(
  ui: PostCogUiDefinition,
  maxComponents: number,
  diagnostics: PteDiagnostic[]
): void {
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

  checkVersion(safety.sanitized, true, diagnostics);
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

  runSchemaValidator(uiSchemaValidator, safety.sanitized, diagnostics);
  if (!hasErrors(diagnostics)) {
    inspectUiSemantics(safety.sanitized as unknown as PostCogUiDefinition, maxComponents, diagnostics);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (safety.sanitized as unknown as PostCogUiDefinition) : undefined,
    diagnostics: capDiagnostics(diagnostics, options?.maxDiagnostics),
  };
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

  checkVersion(safety.sanitized, true, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  runSchemaValidator(themeSchemaValidator, safety.sanitized, diagnostics);
  if (!hasErrors(diagnostics)) {
    inspectThemeSemantics(safety.sanitized as unknown as PostCogThemeDefinition, diagnostics);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (safety.sanitized as unknown as PostCogThemeDefinition) : undefined,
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

  checkVersion(safety.sanitized, true, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  runSchemaValidator(userSchemaValidator, safety.sanitized, diagnostics);
  if (!hasErrors(diagnostics)) {
    inspectUserSemantics(safety.sanitized as unknown as PostCogUserCustomization, diagnostics);
  }

  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (safety.sanitized as unknown as PostCogUserCustomization) : undefined,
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

  checkVersion(safety.sanitized, false, diagnostics);
  if (hasErrors(diagnostics)) {
    return { valid: false, diagnostics };
  }

  runSchemaValidator(hostContextSchemaValidator, safety.sanitized, diagnostics);
  const valid = !hasErrors(diagnostics);
  return {
    valid,
    value: valid ? (safety.sanitized as unknown as PostCogHostContextData) : undefined,
    diagnostics: capDiagnostics(diagnostics, limits?.maxDiagnostics),
  };
}
