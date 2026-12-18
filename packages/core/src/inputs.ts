import {
  ComponentNodeSpec,
  HiddenValuePolicy,
  InputValueType,
  JsonPrimitive,
  PostCogUiDefinition,
  SelectOptionSpec,
} from '@postcog/schemas';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn, hasOwn } from './safe-lookup';

/**
 * Effective input semantics for one state key (PTE-AUD-020, -023, ADR 0007).
 *
 * When `ui.inputs[stateKey]` exists it is authoritative. Otherwise the definition is derived
 * from every field binding of that key with a deterministic, order-independent merge that
 * keeps the strictest constraint. Either way the result never depends on component order.
 */
export interface EffectiveInputDefinition {
  stateKey: string;
  source: 'inputs' | 'fields';
  type?: InputValueType;
  required: boolean;
  default?: JsonPrimitive | JsonPrimitive[];
  hiddenValuePolicy: HiddenValuePolicy;
  min?: number;
  max?: number;
  step?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  sensitive: boolean;
  options?: SelectOptionSpec[];
  optionsSource?: string;
  label?: string;
  labelKey?: string;
}

export type InputValue = JsonPrimitive | JsonPrimitive[] | undefined;

/** Most preserving first: when bindings disagree, the more preserving policy wins. */
const POLICY_PRECEDENCE: HiddenValuePolicy[] = [
  'preserve-and-validate',
  'preserve-skip-optional',
  'use-default-when-hidden',
  'omit-when-hidden',
];

const COMPONENT_VALUE_TYPES: Partial<Record<string, InputValueType>> = {
  'text-input': 'string',
  'multiline-input': 'string',
  'numeric-input': 'number',
  slider: 'number',
  toggle: 'boolean',
  select: 'option',
};

export function inferValueType(componentType: string): InputValueType | undefined {
  return getOwn(COMPONENT_VALUE_TYPES, componentType);
}

function maxDefined(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.max(a, b);
}

function minDefined(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return Math.min(a, b);
}

export interface FieldBindingOccurrence {
  node: ComponentNodeSpec;
}

/** Collects every node bound to a state key, in document order (all screens). */
export function collectFieldBindings(ui: PostCogUiDefinition): Map<string, ComponentNodeSpec[]> {
  const out = new Map<string, ComponentNodeSpec[]>();
  const visit = (node: ComponentNodeSpec): void => {
    const key = node.field?.stateKey;
    if (key) {
      const list = out.get(key) ?? [];
      list.push(node);
      out.set(key, list);
    }
    for (const child of node.children ?? []) visit(child);
  };
  for (const screen of ui.screens) {
    for (const child of screen.children) visit(child);
  }
  return out;
}

/**
 * Builds the effective definition for every bound or declared state key.
 * Conflicts between bindings of the same key are reported once per key, never silently resolved
 * by position.
 */
export function buildEffectiveInputDefinitions(
  ui: PostCogUiDefinition,
  bindings: Map<string, ComponentNodeSpec[]> = collectFieldBindings(ui),
  diagnostics?: PteDiagnostic[]
): Map<string, EffectiveInputDefinition> {
  const result = new Map<string, EffectiveInputDefinition>();
  const stateDefaults = ui.defaults?.stateDefaults ?? {};
  const keys = new Set<string>([...bindings.keys(), ...Object.keys(ui.inputs ?? {})]);

  for (const key of [...keys].sort()) {
    const declared = getOwn(ui.inputs, key);
    const nodes = bindings.get(key) ?? [];
    const fallbackDefault = hasOwn(stateDefaults, key) ? stateDefaults[key] : undefined;

    if (declared) {
      result.set(key, {
        stateKey: key,
        source: 'inputs',
        type: declared.type,
        required: declared.required === true,
        default: declared.default !== undefined ? declared.default : fallbackDefault,
        hiddenValuePolicy: declared.hiddenValuePolicy ?? 'preserve-and-validate',
        min: declared.min,
        max: declared.max,
        step: declared.step,
        minLength: declared.minLength,
        maxLength: declared.maxLength,
        minItems: declared.minItems,
        maxItems: declared.maxItems,
        sensitive: declared.sensitive === true,
        options: declared.options,
        optionsSource: declared.optionsSource,
        label: declared.label,
        labelKey: declared.labelKey,
      });
      continue;
    }

    const types = new Set<InputValueType>();
    const policies = new Set<HiddenValuePolicy>();
    let required = false;
    let sensitive = false;
    let min: number | undefined;
    let max: number | undefined;
    let step: number | undefined;
    let minLength: number | undefined;
    let maxLength: number | undefined;
    let options: SelectOptionSpec[] | undefined;
    let optionsSource: string | undefined;
    let optionsConflict = false;

    for (const node of nodes) {
      const field = node.field!;
      const inferred = inferValueType(node.type);
      if (inferred) types.add(inferred);
      policies.add(field.hiddenValuePolicy ?? 'preserve-and-validate');
      required = required || field.required === true;
      sensitive = sensitive || field.sensitive === true;
      min = maxDefined(min, field.min);
      max = minDefined(max, field.max);
      step = step ?? field.step;
      minLength = maxDefined(minLength, field.minLength);
      maxLength = minDefined(maxLength, field.maxLength);
      if (field.optionsSource) {
        if (optionsSource !== undefined && optionsSource !== field.optionsSource) optionsConflict = true;
        optionsSource = optionsSource ?? field.optionsSource;
      }
      if (field.options && field.options.length > 0) {
        if (!options) {
          options = field.options;
        } else {
          const allowed = new Set(field.options.map((o) => o.value));
          const narrowed = options.filter((o) => allowed.has(o.value));
          if (narrowed.length !== options.length) optionsConflict = true;
          options = narrowed;
        }
      }
    }

    if (types.size > 1 && diagnostics) {
      diagnostics.push(
        createDiagnostic(
          'INPUT_DEFINITION_CONFLICT',
          'warning',
          `$.state(${key})`,
          `Nodes bound to "${key}" imply different value types; declare it in "inputs" to make the type authoritative.`
        )
      );
    }
    if (policies.size > 1 && diagnostics) {
      diagnostics.push(
        createDiagnostic(
          'INPUT_DEFINITION_CONFLICT',
          'warning',
          `$.state(${key})`,
          `Nodes bound to "${key}" declare different hidden-value policies; the most preserving one applies.`
        )
      );
    }
    if (optionsConflict && diagnostics) {
      diagnostics.push(
        createDiagnostic(
          'INPUT_DEFINITION_CONFLICT',
          'warning',
          `$.state(${key})`,
          `Nodes bound to "${key}" declare different options; only options common to all bindings are accepted.`
        )
      );
    }

    const firstNode = nodes[0];
    result.set(key, {
      stateKey: key,
      source: 'fields',
      type: types.size === 1 ? [...types][0] : undefined,
      required,
      default: fallbackDefault,
      hiddenValuePolicy: POLICY_PRECEDENCE.find((p) => policies.has(p)) ?? 'preserve-and-validate',
      min,
      max,
      step,
      minLength,
      maxLength,
      sensitive,
      options,
      optionsSource,
      label: firstNode?.props?.label,
      labelKey: firstNode?.props?.labelKey,
    });
  }

  return result;
}

export function isEmptyInputValue(value: InputValue): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim().length === 0) ||
    (Array.isArray(value) && value.length === 0)
  );
}

export type InputProblemCode =
  | 'required'
  | 'type'
  | 'not-finite'
  | 'not-integer'
  | 'min'
  | 'max'
  | 'min-length'
  | 'max-length'
  | 'option'
  | 'min-items'
  | 'max-items';

export interface InputProblem {
  code: InputProblemCode;
  /** Human-readable English message. Never contains the offending value. */
  message: string;
  /** Values for localized templates (`pte.validation.<code>`): label and the violated bound. */
  params: Record<string, string | number>;
}

export interface InputCheckOptions {
  /** Runtime option lists keyed by optionsSource id (host-supplied). */
  optionSources?: Record<string, SelectOptionSpec[]>;
}

function allowedOptionValues(
  def: EffectiveInputDefinition,
  options: InputCheckOptions | undefined
): Set<string> | undefined {
  if (def.optionsSource) {
    const runtime = getOwn(options?.optionSources, def.optionsSource);
    if (runtime) return new Set(runtime.map((o) => o.value));
    // Unknown runtime options: fail closed for a non-empty value.
    return new Set<string>();
  }
  if (def.options && def.options.length > 0) return new Set(def.options.map((o) => o.value));
  return undefined;
}

/**
 * Checks one value against its effective definition. Pure; messages never echo the value.
 * `label` is the display label (already localized by the caller when applicable).
 */
export function checkInputValue(
  def: EffectiveInputDefinition,
  value: InputValue,
  label: string,
  options?: InputCheckOptions
): InputProblem[] {
  if (isEmptyInputValue(value)) {
    return def.required ? [{ code: 'required', message: `${label} is required.`, params: { label } }] : [];
  }
  const problems: InputProblem[] = [];
  const type = def.type;

  if (type === 'number' || type === 'integer') {
    if (typeof value !== 'number') {
      return [{ code: 'type', message: `${label} must be a number.`, params: { label } }];
    }
    if (!Number.isFinite(value)) {
      return [{ code: 'not-finite', message: `${label} must be a finite number.`, params: { label } }];
    }
    if (type === 'integer' && !Number.isInteger(value)) {
      problems.push({ code: 'not-integer', message: `${label} must be a whole number.`, params: { label } });
    }
  } else if (type === 'boolean') {
    if (typeof value !== 'boolean') return [{ code: 'type', message: `${label} must be on or off.`, params: { label } }];
    return problems;
  } else if (type === 'string' || type === 'option') {
    if (typeof value !== 'string') return [{ code: 'type', message: `${label} must be text.`, params: { label } }];
  } else if (type === 'option-list' || type === 'string-list') {
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      return [{ code: 'type', message: `${label} must be a list of values.`, params: { label } }];
    }
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return [{ code: 'not-finite', message: `${label} must be a finite number.`, params: { label } }];
    }
    if (def.min !== undefined && value < def.min) {
      problems.push({ code: 'min', message: `${label} must be at least ${def.min}.`, params: { label, min: def.min! } });
    }
    if (def.max !== undefined && value > def.max) {
      problems.push({ code: 'max', message: `${label} must not exceed ${def.max}.`, params: { label, max: def.max! } });
    }
  }

  if (typeof value === 'string') {
    if (def.minLength !== undefined && value.trim().length < def.minLength) {
      problems.push({ code: 'min-length', message: `${label} must be at least ${def.minLength} characters.`, params: { label, minLength: def.minLength! } });
    }
    if (def.maxLength !== undefined && value.length > def.maxLength) {
      problems.push({ code: 'max-length', message: `${label} must not exceed ${def.maxLength} characters.`, params: { label, maxLength: def.maxLength! } });
    }
    const allowed = allowedOptionValues(def, options);
    if (allowed && (type === 'option' || type === undefined) && !allowed.has(value)) {
      problems.push({ code: 'option', message: `${label} has an unsupported option.`, params: { label } });
    }
  }

  if (Array.isArray(value)) {
    if (def.minItems !== undefined && value.length < def.minItems) {
      problems.push({ code: 'min-items', message: `${label} needs at least ${def.minItems} selections.`, params: { label, minItems: def.minItems! } });
    }
    if (def.maxItems !== undefined && value.length > def.maxItems) {
      problems.push({ code: 'max-items', message: `${label} allows at most ${def.maxItems} selections.`, params: { label, maxItems: def.maxItems! } });
    }
    const allowed = allowedOptionValues(def, options);
    if (allowed && type !== 'string-list' && value.some((v) => typeof v !== 'string' || !allowed.has(v))) {
      problems.push({ code: 'option', message: `${label} has an unsupported option.`, params: { label } });
    }
  }

  return problems;
}
