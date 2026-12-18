import {
  BUILT_IN_COMPONENT_TYPES,
  CUSTOM_COMPONENT_TYPE_PATTERN,
  PTE_SCHEMA_VERSION,
  SchemaValidationMode,
} from '@postcog/schemas';
import { createDiagnostic, PteDiagnostic } from './diagnostics';
import { getOwn, hasOwn } from './safe-lookup';

/**
 * Forward compatibility (PTE-AUD-001, ADR 0006).
 *
 * A definition declaring a newer minor version than the engine is validated in tolerant
 * mode. The tolerant normalizer walks the data alongside the engine's own JSON Schema and:
 *
 * - removes unknown properties in presentation positions, reporting UNKNOWN_FIELD_IGNORED;
 * - never ignores unknown semantics permissively: an unknown property or condition kind inside
 *   an action, field, input, condition or customization block degrades the owning node
 *   (fail-closed: shown as unavailable, its action is not executable, its value is not
 *   submitted) and reports UNSUPPORTED_SEMANTICS;
 * - replaces unknown component types with the reserved `pte:unsupported` type so the
 *   renderer shows a visible fallback, and records the original type.
 *
 * The normalized definition is always re-validated against the strict schema afterwards.
 * The sanitized original is returned separately so export and round trips keep every field.
 */

/** Reserved engine namespace. `pte:unsupported` marks a degraded component node. */
export const PTE_UNSUPPORTED_COMPONENT_TYPE = 'pte:unsupported';
/** Reserved extension key carrying degradation details on a normalized node. */
export const PTE_DEGRADED_EXTENSION_KEY = 'pte:degraded';

export interface DegradedNodeInfo {
  nodeId: string;
  reasons: string[];
  originalType?: string;
}

export interface CompatibilityReport {
  declaredVersion?: string;
  engineVersion: string;
  mode: SchemaValidationMode;
  /** JSON paths of properties removed by tolerant normalization. */
  ignoredFields: string[];
  degradedNodes: DegradedNodeInfo[];
}

interface JsonSchemaNode {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, JsonSchemaNode>;
  additionalProperties?: boolean | JsonSchemaNode;
  items?: JsonSchemaNode;
  oneOf?: JsonSchemaNode[];
  anyOf?: JsonSchemaNode[];
  const?: unknown;
  enum?: unknown[];
  [key: string]: unknown;
}

const SEMANTIC_DEFS = new Set(['ActionBinding', 'FieldBinding', 'InputDefinition', 'VisibilityCondition']);
const SEMANTIC_PROPERTIES = new Set(['customization', 'customizationPolicy']);

interface WalkState {
  semantic: boolean;
  nodeId?: string;
  inputKey?: string;
  headerActionIndex?: number;
}

interface NormalizeContext {
  root: { $defs?: Record<string, JsonSchemaNode> };
  ignoredFields: string[];
  diagnostics: PteDiagnostic[];
  degraded: Map<string, DegradedNodeInfo>;
  degradedInputs: Set<string>;
  degradedHeaderActions: Set<number>;
  policyUnknown: boolean;
}

function resolveRef(ctx: NormalizeContext, schema: JsonSchemaNode): { schema: JsonSchemaNode; defName?: string } {
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/$defs/')) {
    const defName = schema.$ref.slice('#/$defs/'.length);
    const resolved = getOwn(ctx.root.$defs ?? {}, defName);
    if (resolved) return { schema: resolved, defName };
  }
  return { schema };
}

function degradeNode(ctx: NormalizeContext, nodeId: string, reason: string, originalType?: string): void {
  const existing = ctx.degraded.get(nodeId) ?? { nodeId, reasons: [] };
  if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
  if (originalType !== undefined) existing.originalType = originalType;
  ctx.degraded.set(nodeId, existing);
}

function recordUnsupportedSemantics(ctx: NormalizeContext, state: WalkState, path: string, what: string): void {
  ctx.diagnostics.push(
    createDiagnostic(
      'UNSUPPORTED_SEMANTICS',
      'warning',
      path,
      `${what} is not understood by engine ${PTE_SCHEMA_VERSION}; the owning element is disabled instead of being interpreted permissively.`
    )
  );
  if (state.nodeId) {
    degradeNode(ctx, state.nodeId, `unsupported-semantics:${path}`);
  } else if (state.inputKey) {
    ctx.degradedInputs.add(state.inputKey);
  } else if (state.headerActionIndex !== undefined) {
    ctx.degradedHeaderActions.add(state.headerActionIndex);
  } else {
    ctx.policyUnknown = true;
  }
}

function branchMatches(branch: JsonSchemaNode, data: Record<string, unknown>): boolean {
  const kindSchema = branch.properties?.kind;
  if (!kindSchema) return false;
  if (kindSchema.const !== undefined) return kindSchema.const === data.kind;
  if (Array.isArray(kindSchema.enum)) return kindSchema.enum.includes(data.kind);
  return false;
}

function normalizeValue(
  ctx: NormalizeContext,
  rawSchema: JsonSchemaNode,
  data: unknown,
  path: string,
  inherited: WalkState,
  propertyName?: string
): { keep: boolean; value: unknown } {
  const { schema, defName } = resolveRef(ctx, rawSchema);
  const state: WalkState = { ...inherited };
  if (defName && SEMANTIC_DEFS.has(defName)) state.semantic = true;
  if (propertyName && SEMANTIC_PROPERTIES.has(propertyName)) state.semantic = true;
  if (defName === 'ComponentNode' && data && typeof data === 'object' && typeof (data as Record<string, unknown>).id === 'string') {
    state.nodeId = (data as Record<string, unknown>).id as string;
  }

  const branches = schema.oneOf ?? schema.anyOf;
  if (branches && data && typeof data === 'object' && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const discriminated = branches.filter((b) => resolveRef(ctx, b).schema.properties?.kind);
    if (discriminated.length > 0) {
      const match = discriminated.find((b) => branchMatches(resolveRef(ctx, b).schema, record));
      if (!match) {
        recordUnsupportedSemantics(ctx, state, path, `Condition kind "${String(record.kind)}"`);
        return { keep: false, value: undefined };
      }
      return normalizeValue(ctx, match, data, path, state);
    }
    // Non-discriminated object union: normalize against the first object branch.
    const objectBranch = branches.find((b) => resolveRef(ctx, b).schema.properties);
    if (objectBranch) {
      return normalizeValue(ctx, objectBranch, data, path, state);
    }
    return { keep: true, value: data };
  }

  if (Array.isArray(data)) {
    const itemSchema = schema.items;
    if (!itemSchema) return { keep: true, value: data };
    const out: unknown[] = [];
    data.forEach((item, idx) => {
      const itemState = path === '$.shell.headerActions' ? { ...state, headerActionIndex: idx } : state;
      const normalized = normalizeValue(ctx, itemSchema, item, `${path}[${idx}]`, itemState);
      if (normalized.keep) out.push(normalized.value);
    });
    return { keep: true, value: out };
  }

  if (data && typeof data === 'object' && (schema.properties || schema.additionalProperties !== undefined)) {
    const record = data as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record)) {
      const childPath = `${path}.${key}`;
      const known = schema.properties && hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
      if (known) {
        const childState = path === '$.inputs' ? state : state;
        const normalized = normalizeValue(ctx, known, record[key], childPath, childState, key);
        if (normalized.keep) out[key] = normalized.value;
        continue;
      }
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        const childState = path === '$.inputs' ? { ...state, inputKey: key } : state;
        const normalized = normalizeValue(ctx, schema.additionalProperties, record[key], childPath, childState, key);
        if (normalized.keep) out[key] = normalized.value;
        continue;
      }
      if (schema.additionalProperties === false) {
        ctx.ignoredFields.push(childPath);
        if (state.semantic) {
          recordUnsupportedSemantics(ctx, state, childPath, `Property "${key}"`);
        } else {
          ctx.diagnostics.push(
            createDiagnostic(
              'UNKNOWN_FIELD_IGNORED',
              'warning',
              childPath,
              `Unknown property "${key}" from a newer schema minor version was ignored.`
            )
          );
        }
        continue;
      }
      out[key] = record[key];
    }
    return { keep: true, value: out };
  }

  return { keep: true, value: data };
}

const BUILT_IN_SET = new Set<string>(BUILT_IN_COMPONENT_TYPES);
const CUSTOM_TYPE_REGEX = new RegExp(CUSTOM_COMPONENT_TYPE_PATTERN);

function visitComponentNodes(
  nodes: unknown,
  path: string,
  visit: (node: Record<string, unknown>, path: string) => void
): void {
  if (!Array.isArray(nodes)) return;
  nodes.forEach((node, idx) => {
    if (!node || typeof node !== 'object') return;
    const nodePath = `${path}[${idx}]`;
    visit(node as Record<string, unknown>, nodePath);
    visitComponentNodes((node as Record<string, unknown>).children, `${nodePath}.children`, visit);
  });
}

export interface TolerantNormalizationResult {
  value: Record<string, unknown>;
  report: CompatibilityReport;
  diagnostics: PteDiagnostic[];
}

/**
 * Tolerant normalization for a UI definition declaring a newer minor version.
 * `schema` must be the engine's strict UI JSON Schema.
 */
export function normalizeUiForCompatibility(
  data: Record<string, unknown>,
  schema: object,
  declaredVersion: string | undefined
): TolerantNormalizationResult {
  const ctx: NormalizeContext = {
    root: schema as NormalizeContext['root'],
    ignoredFields: [],
    diagnostics: [],
    degraded: new Map(),
    degradedInputs: new Set(),
    degradedHeaderActions: new Set(),
    policyUnknown: false,
  };
  const normalized = normalizeValue(ctx, schema as JsonSchemaNode, data, '$', { semantic: false }).value as Record<
    string,
    unknown
  >;

  // Unknown component types render a visible fallback.
  const screens = Array.isArray(normalized.screens) ? normalized.screens : [];
  screens.forEach((screen, sIdx) => {
    if (!screen || typeof screen !== 'object') return;
    visitComponentNodes((screen as Record<string, unknown>).children, `$.screens[${sIdx}].children`, (node, nodePath) => {
      const type = node.type;
      const id = typeof node.id === 'string' ? node.id : undefined;
      if (typeof type === 'string' && !BUILT_IN_SET.has(type) && !CUSTOM_TYPE_REGEX.test(type) && id) {
        ctx.diagnostics.push(
          createDiagnostic(
            'UNSUPPORTED_COMPONENT_TYPE',
            'warning',
            `${nodePath}.type`,
            `Component type "${type}" is not supported by engine ${PTE_SCHEMA_VERSION}; a visible fallback is rendered.`
          )
        );
        degradeNode(ctx, id, 'unsupported-component-type', type);
        node.type = PTE_UNSUPPORTED_COMPONENT_TYPE;
      }
      // Nodes bound to an input whose semantics are not understood degrade too.
      const field = node.field as Record<string, unknown> | undefined;
      if (id && field && typeof field.stateKey === 'string' && ctx.degradedInputs.has(field.stateKey)) {
        degradeNode(ctx, id, `unsupported-input:${field.stateKey}`);
      }
    });
  });

  // Attach degradation markers in-band (fail-closed only: a marker can disable, never enable).
  if (ctx.degraded.size > 0) {
    screens.forEach((screen) => {
      if (!screen || typeof screen !== 'object') return;
      visitComponentNodes((screen as Record<string, unknown>).children, '$', (node) => {
        const id = typeof node.id === 'string' ? node.id : undefined;
        const info = id ? ctx.degraded.get(id) : undefined;
        if (!info) return;
        const extensions = (node.extensions && typeof node.extensions === 'object' ? node.extensions : {}) as Record<
          string,
          unknown
        >;
        node.extensions = {
          ...extensions,
          [PTE_DEGRADED_EXTENSION_KEY]: {
            reasons: [...info.reasons],
            ...(info.originalType !== undefined ? { originalType: info.originalType } : {}),
          },
        };
      });
    });
  }

  // Header actions with unknown semantics are removed: never executable, never silently permissive.
  if (ctx.degradedHeaderActions.size > 0) {
    const shell = normalized.shell as Record<string, unknown> | undefined;
    if (shell && Array.isArray(shell.headerActions)) {
      shell.headerActions = shell.headerActions.filter((_, idx) => !ctx.degradedHeaderActions.has(idx));
    }
  }

  // Unknown customization-policy semantics: disable all user customization for this definition.
  if (ctx.policyUnknown) {
    normalized.customizationPolicy = {
      allowThemeOverride: false,
      allowDensityOverride: false,
      allowModeSwitch: false,
      allowSectionReordering: false,
    };
  }

  return {
    value: normalized,
    diagnostics: ctx.diagnostics,
    report: {
      declaredVersion,
      engineVersion: PTE_SCHEMA_VERSION,
      mode: 'tolerant',
      ignoredFields: ctx.ignoredFields,
      degradedNodes: [...ctx.degraded.values()],
    },
  };
}

/** Tolerant normalization for theme, user customization and host context documents (no node semantics). */
export function normalizeDocumentForCompatibility(
  data: Record<string, unknown>,
  schema: object,
  declaredVersion: string | undefined
): TolerantNormalizationResult {
  const ctx: NormalizeContext = {
    root: schema as NormalizeContext['root'],
    ignoredFields: [],
    diagnostics: [],
    degraded: new Map(),
    degradedInputs: new Set(),
    degradedHeaderActions: new Set(),
    policyUnknown: false,
  };
  const normalized = normalizeValue(ctx, schema as JsonSchemaNode, data, '$', { semantic: false }).value as Record<
    string,
    unknown
  >;
  return {
    value: normalized,
    diagnostics: ctx.diagnostics,
    report: {
      declaredVersion,
      engineVersion: PTE_SCHEMA_VERSION,
      mode: 'tolerant',
      ignoredFields: ctx.ignoredFields,
      degradedNodes: [],
    },
  };
}

/** Reads degradation details from a normalized node, if any. */
export function getDegradedInfo(node: { type: string; extensions?: Record<string, unknown> }): {
  reasons: string[];
  originalType?: string;
} | undefined {
  const marker = getOwn(node.extensions as Record<string, unknown> | undefined, PTE_DEGRADED_EXTENSION_KEY);
  if (marker && typeof marker === 'object') {
    const m = marker as { reasons?: unknown; originalType?: unknown };
    return {
      reasons: Array.isArray(m.reasons) ? m.reasons.filter((r): r is string => typeof r === 'string') : [],
      originalType: typeof m.originalType === 'string' ? m.originalType : undefined,
    };
  }
  if (node.type === PTE_UNSUPPORTED_COMPONENT_TYPE || node.type.startsWith('pte:')) {
    return { reasons: ['unsupported-component-type'] };
  }
  return undefined;
}
