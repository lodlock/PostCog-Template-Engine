import { createDiagnostic, PteDiagnostic } from './diagnostics';

export interface InputSafetyLimits {
  maxBytes?: number;
  maxDepth?: number;
}

export const DEFAULT_INPUT_SAFETY_LIMITS: Required<InputSafetyLimits> = {
  maxBytes: 524288, // 512 KiB
  maxDepth: 24,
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

function measureUtf8Bytes(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).byteLength;
  }
  return input.length * 2;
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

function sanitizeCloneRecursive(
  value: unknown,
  path: string,
  depth: number,
  maxDepth: number,
  diagnostics: PteDiagnostic[],
  isRefContext: boolean
): unknown {
  if (depth > maxDepth) {
    diagnostics.push(
      createDiagnostic(
        'MAX_DEPTH_EXCEEDED',
        'error',
        path,
        `Configuration nesting depth exceeds maximum allowed (${maxDepth}).`
      )
    );
    return undefined;
  }

  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }

  if (typeof value === 'string') {
    checkStringSafety(value, path, isRefContext, diagnostics);
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      sanitizeCloneRecursive(item, `${path}[${idx}]`, depth + 1, maxDepth, diagnostics, isRefContext)
    );
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const key of Object.getOwnPropertyNames(record)) {
      if (FORBIDDEN_PROPERTY_NAMES.has(key)) {
        diagnostics.push(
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
      clean[key] = sanitizeCloneRecursive(
        record[key],
        `${path}.${key}`,
        depth + 1,
        maxDepth,
        diagnostics,
        nextRefContext
      );
    }
    return clean;
  }

  return undefined;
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

  const sanitized = sanitizeCloneRecursive(parsed, '$', 0, maxDepth, diagnostics, false);
  const ok = !diagnostics.some((d) => d.severity === 'error');
  return {
    ok,
    sanitized: ok ? (sanitized as T) : undefined,
    diagnostics,
  };
}
