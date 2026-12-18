import { capDiagnostics, createDiagnostic, PteDiagnostic } from './diagnostics';

export interface InputSafetyLimits {
  /** Maximum UTF-8 size of a string payload, and of all string content in a programmatic object. */
  maxBytes?: number;
  /** Maximum nesting depth. */
  maxDepth?: number;
  /** Maximum number of values visited (objects, arrays and primitives). Bounds shared-reference fan-out. */
  maxNodes?: number;
  /** Maximum length of any single array. */
  maxArrayLength?: number;
  /** Maximum number of diagnostics returned. */
  maxDiagnostics?: number;
}

export const DEFAULT_INPUT_SAFETY_LIMITS: Required<InputSafetyLimits> = {
  maxBytes: 524288, // 512 KiB
  maxDepth: 24,
  maxNodes: 100000,
  maxArrayLength: 5000,
  maxDiagnostics: 100,
};

const FORBIDDEN_PROPERTY_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
/**
 * Context-aware string policy (PTE-AUD-015, ADR 0011).
 *
 * - text: labels, prose, state defaults, extension data. Shown or passed as data, never
 *   loaded or executed by PTE. URLs and prose mentioning markup are allowed; a value that is
 *   itself a script URI is still rejected everywhere.
 * - identifier: ids, references, routes, state keys. Path traversal and URI schemes are
 *   rejected (schemas already restrict their shape).
 * - resource: values the platform resolves automatically (font families). Any URI scheme
 *   (http, file, content, intent, data, ...), path separators and traversal are rejected:
 *   resources are referenced only by host-resolved ids (ResourceRef).
 */
export type StringContext = 'text' | 'identifier' | 'resource';

/** Whole-value script URIs: rejected in every context. */
const EXECUTABLE_URI = /^\s*(javascript|vbscript|livescript)\s*:|^\s*data\s*:\s*(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript)/i;
const ANY_URI_SCHEME = /^\s*[a-zA-Z][a-zA-Z0-9+.-]*:/;
const NETWORK_OR_FILE_URI = /^\s*(https?|wss?|ftp|file|content|intent):/i;
const PATH_TRAVERSAL_PATTERNS = [
  /(^|[\\/])\.\.([\\/]|$)/,
  /^[a-zA-Z]:\\/,
  /^\\\\[^\\]/,
  /^\/(etc|var|usr|bin|proc|sys|root)\b/i,
];

/**
 * Exact UTF-8 byte length without platform APIs (no TextEncoder, no Buffer), so the core
 * runs unchanged on Node, Hermes and browsers (PTE-AUD-024). Lone surrogates count as the
 * three-byte replacement character, matching TextEncoder.
 */
export function measureUtf8Bytes(input: string): number {
  let bytes = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function checkStringSafety(
  value: string,
  path: string,
  context: StringContext,
  diagnostics: PteDiagnostic[]
): void {
  if (EXECUTABLE_URI.test(value)) {
    diagnostics.push(
      createDiagnostic(
        'EXECUTABLE_CONTENT_FORBIDDEN',
        'error',
        path,
        'Executable scripts or script URIs are forbidden in declarative configurations.'
      )
    );
    return;
  }

  if (context === 'text' || path === '$.$schema') {
    return;
  }

  if (context === 'resource' ? ANY_URI_SCHEME.test(value) : NETWORK_OR_FILE_URI.test(value)) {
    diagnostics.push(
      createDiagnostic(
        'REMOTE_RESOURCE_FORBIDDEN',
        'error',
        path,
        'URIs are forbidden here; resources are referenced by host-resolved ids only.'
      )
    );
    return;
  }

  const trimmed = value.trim();
  if (PATH_TRAVERSAL_PATTERNS.some((pattern) => pattern.test(trimmed)) || (context === 'resource' && /[\\/]/.test(trimmed))) {
    diagnostics.push(
      createDiagnostic(
        'PATH_TRAVERSAL_FORBIDDEN',
        'error',
        path,
        'Filesystem path traversal or OS-specific absolute paths are forbidden.'
      )
    );
  }
}

/** Keys whose string values the platform resolves as resources. */
const RESOURCE_KEYS = new Set(['fontFamilySans', 'fontFamilyMono']);

const IDENTIFIER_OR_REF_KEYS = new Set([
  'id',
  'appId',
  'moduleId',
  'profileId',
  'hostId',
  'themeId',
  'activeThemeId',
  'defaultScreenId',
  'defaultLandingScreenId',
  'screenId',
  'preferredTabId',
  'extends',
  'route',
  'stateKey',
  'optionsSource',
  'textBinding',
  'statusToneBinding',
  'badgeBinding',
  'actionId',
]);

interface WalkContext {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxArrayLength: number;
  readonly maxStringBytes: number | undefined;
  readonly diagnostics: PteDiagnostic[];
  /** Objects on the current path: a repeat is a cycle. */
  readonly ancestors: Set<object>;
  visited: number;
  stringBytes: number;
  /** Set after a fatal structural error; traversal stops so work stays bounded. */
  aborted: boolean;
}

function abortWith(ctx: WalkContext, code: PteDiagnostic['code'], path: string, message: string): undefined {
  ctx.diagnostics.push(createDiagnostic(code, 'error', path, message));
  ctx.aborted = true;
  return undefined;
}

/**
 * Clones untrusted input into plain data while enforcing the safety policy.
 *
 * Work is bounded (PTE-AUD-013): a cycle is detected through the ancestor set, every
 * visited value counts against maxNodes (so a shared-reference DAG cannot fan out
 * exponentially), and the first depth, budget or cycle violation aborts the walk instead
 * of producing one diagnostic per path.
 */
function sanitizeCloneRecursive(
  value: unknown,
  path: string,
  depth: number,
  ctx: WalkContext,
  context: StringContext
): unknown {
  if (ctx.aborted) {
    return undefined;
  }
  ctx.visited += 1;
  if (ctx.visited > ctx.maxNodes) {
    return abortWith(
      ctx,
      'NODE_BUDGET_EXCEEDED',
      path,
      `Configuration contains more than ${ctx.maxNodes} values.`
    );
  }
  if (depth > ctx.maxDepth) {
    return abortWith(
      ctx,
      'MAX_DEPTH_EXCEEDED',
      path,
      `Configuration nesting depth exceeds maximum allowed (${ctx.maxDepth}).`
    );
  }

  if (value === null || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string') {
    if (ctx.maxStringBytes !== undefined) {
      ctx.stringBytes += measureUtf8Bytes(value);
      if (ctx.stringBytes > ctx.maxStringBytes) {
        return abortWith(
          ctx,
          'INPUT_TOO_LARGE',
          path,
          `String content exceeds maximum allowed (${ctx.maxStringBytes} bytes).`
        );
      }
    }
    checkStringSafety(value, path, context, ctx.diagnostics);
    return value;
  }

  if (typeof value !== 'object') {
    // functions, symbols, bigints and undefined are not JSON data
    return undefined;
  }

  if (ctx.ancestors.has(value)) {
    return abortWith(ctx, 'CYCLIC_REFERENCE', path, 'Configuration contains a cyclic reference.');
  }

  if (Array.isArray(value)) {
    if (value.length > ctx.maxArrayLength) {
      return abortWith(
        ctx,
        'ARRAY_TOO_LONG',
        path,
        `Array length ${value.length} exceeds maximum allowed (${ctx.maxArrayLength}).`
      );
    }
    ctx.ancestors.add(value);
    const out: unknown[] = [];
    for (let idx = 0; idx < value.length; idx += 1) {
      out.push(sanitizeCloneRecursive(value[idx], `${path}[${idx}]`, depth + 1, ctx, context));
      if (ctx.aborted) break;
    }
    ctx.ancestors.delete(value);
    return out;
  }

  const record = value as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  ctx.ancestors.add(value);
  for (const key of Object.getOwnPropertyNames(record)) {
    if (FORBIDDEN_PROPERTY_NAMES.has(key)) {
      ctx.diagnostics.push(
        createDiagnostic(
          'UNSAFE_PROPERTY_NAME',
          'error',
          `${path}.${key}`,
          `Forbidden unsafe object property "${key}".`
        )
      );
      continue;
    }
    const nextContext: StringContext = RESOURCE_KEYS.has(key)
      ? 'resource'
      : IDENTIFIER_OR_REF_KEYS.has(key) ||
          path.endsWith('.hiddenNodeIds') ||
          path.endsWith('.shownNodeIds') ||
          path.endsWith('.collapsedPanelIds') ||
          path.endsWith('.expandedPanelIds') ||
          path.endsWith('.sectionOrder') ||
          path.endsWith('.requiredCapabilities') ||
          path.endsWith('.screenIds')
        ? 'identifier'
        : 'text';
    const cleaned = sanitizeCloneRecursive(record[key], `${path}.${key}`, depth + 1, ctx, nextContext);
    if (ctx.aborted) break;
    if (cleaned !== undefined) {
      clean[key] = cleaned;
    }
  }
  ctx.ancestors.delete(value);
  return clean;
}

export interface InspectInputResult<T = unknown> {
  ok: boolean;
  sanitized?: T;
  diagnostics: PteDiagnostic[];
}

/**
 * Parses (if string) and sanitizes untrusted JSON input while enforcing size, depth,
 * prototype-pollution, remote-URI, executable-content, and path-traversal guards.
 */
export function inspectUntrustedInput<T = unknown>(
  rawOrObject: unknown,
  limits?: InputSafetyLimits
): InspectInputResult<T> {
  const maxBytes = limits?.maxBytes ?? DEFAULT_INPUT_SAFETY_LIMITS.maxBytes;
  const maxDepth = limits?.maxDepth ?? DEFAULT_INPUT_SAFETY_LIMITS.maxDepth;
  const maxDiagnostics = limits?.maxDiagnostics ?? DEFAULT_INPUT_SAFETY_LIMITS.maxDiagnostics;
  const diagnostics: PteDiagnostic[] = [];

  let parsed: unknown = rawOrObject;
  if (typeof rawOrObject === 'string') {
    const byteLength = measureUtf8Bytes(rawOrObject);
    if (byteLength > maxBytes) {
      diagnostics.push(
        createDiagnostic(
          'INPUT_TOO_LARGE',
          'error',
          '$',
          `Input payload (${byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes).`
        )
      );
      return { ok: false, diagnostics };
    }
    try {
      parsed = JSON.parse(rawOrObject);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown JSON parse failure';
      diagnostics.push(createDiagnostic('INVALID_JSON', 'error', '$', `Malformed JSON: ${msg}`));
      return { ok: false, diagnostics };
    }
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    diagnostics.push(
      createDiagnostic('SCHEMA_VALIDATION_ERROR', 'error', '$', 'Configuration root must be a JSON object.')
    );
    return { ok: false, diagnostics };
  }

  const ctx: WalkContext = {
    maxDepth,
    maxNodes: limits?.maxNodes ?? DEFAULT_INPUT_SAFETY_LIMITS.maxNodes,
    maxArrayLength: limits?.maxArrayLength ?? DEFAULT_INPUT_SAFETY_LIMITS.maxArrayLength,
    // A string payload was already measured as a whole; programmatic objects are measured
    // by their string content so both entry points share one size budget (PTE-AUD-026).
    maxStringBytes: typeof rawOrObject === 'string' ? undefined : maxBytes,
    diagnostics,
    ancestors: new Set<object>(),
    visited: 0,
    stringBytes: 0,
    aborted: false,
  };
  const sanitized = sanitizeCloneRecursive(parsed, '$', 0, ctx, 'text');
  const ok = !diagnostics.some((d) => d.severity === 'error');
  return {
    ok,
    sanitized: ok ? (sanitized as T) : undefined,
    diagnostics: capDiagnostics(diagnostics, maxDiagnostics),
  };
}
