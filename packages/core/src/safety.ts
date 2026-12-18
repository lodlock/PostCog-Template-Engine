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
const EXECUTABLE_PATTERNS = [
  /^\s*javascript:/i,
  /^\s*vbscript:/i,
  /^\s*data:text\/html/i,
  /<\s*script\b/i,
  /\bon\w+\s*=\s*['"]/i,
];
const REMOTE_URI_PATTERNS = [
  /^https?:\/\//i,
  /^wss?:\/\//i,
  /^ftp:\/\//i,
  /^file:\/\//i,
];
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
  isIdentifierOrFontOrRef: boolean,
  diagnostics: PteDiagnostic[]
): void {
  for (const pattern of EXECUTABLE_PATTERNS) {
    if (pattern.test(value)) {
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
  }

  for (const pattern of REMOTE_URI_PATTERNS) {
    if (pattern.test(value.trim())) {
      // Allow JSON Schema $schema identifiers only at root $schema property.
      if (path !== '$.$schema') {
        diagnostics.push(
          createDiagnostic(
            'REMOTE_RESOURCE_FORBIDDEN',
            'error',
            path,
            'Remote or file URIs are forbidden in offline declarative configurations.'
          )
        );
        return;
      }
    }
  }

  if (isIdentifierOrFontOrRef) {
    for (const pattern of PATH_TRAVERSAL_PATTERNS) {
      if (pattern.test(value.trim())) {
        diagnostics.push(
          createDiagnostic(
            'PATH_TRAVERSAL_FORBIDDEN',
            'error',
            path,
            'Filesystem path traversal or OS-specific absolute paths are forbidden.'
          )
        );
        return;
      }
    }
  }
}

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
  'fontFamilySans',
  'fontFamilyMono',
  'stateKey',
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
  isRefContext: boolean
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
    checkStringSafety(value, path, isRefContext, ctx.diagnostics);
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
      out.push(sanitizeCloneRecursive(value[idx], `${path}[${idx}]`, depth + 1, ctx, isRefContext));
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
    const nextRefContext =
      IDENTIFIER_OR_REF_KEYS.has(key) ||
      path.endsWith('.hiddenNodeIds') ||
      path.endsWith('.shownNodeIds') ||
      path.endsWith('.collapsedPanelIds') ||
      path.endsWith('.expandedPanelIds') ||
      path.endsWith('.sectionOrder');
    const cleaned = sanitizeCloneRecursive(record[key], `${path}.${key}`, depth + 1, ctx, nextRefContext);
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
  const sanitized = sanitizeCloneRecursive(parsed, '$', 0, ctx, false);
  const ok = !diagnostics.some((d) => d.severity === 'error');
  return {
    ok,
    sanitized: ok ? (sanitized as T) : undefined,
    diagnostics: capDiagnostics(diagnostics, maxDiagnostics),
  };
}
