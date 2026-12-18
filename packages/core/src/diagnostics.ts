export type DiagnosticSeverity = 'error' | 'warning';

export type DiagnosticCode =
  | 'INVALID_JSON'
  | 'INPUT_TOO_LARGE'
  | 'MAX_DEPTH_EXCEEDED'
  | 'MAX_COMPONENTS_EXCEEDED'
  | 'CYCLIC_REFERENCE'
  | 'NODE_BUDGET_EXCEEDED'
  | 'ARRAY_TOO_LONG'
  | 'DIAGNOSTICS_TRUNCATED'
  | 'UNSAFE_PROPERTY_NAME'
  | 'EXECUTABLE_CONTENT_FORBIDDEN'
  | 'REMOTE_RESOURCE_FORBIDDEN'
  | 'PATH_TRAVERSAL_FORBIDDEN'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'SCHEMA_VERSION_MINOR_NEWER'
  | 'SCHEMA_VALIDATION_ERROR'
  | 'DUPLICATE_IDENTIFIER'
  | 'INVALID_SCREEN_REFERENCE'
  | 'INVALID_COMPONENT_TYPE'
  | 'INVALID_COLOR_VALUE'
  | 'INVALID_TOKEN_REFERENCE'
  | 'TOKEN_ALIAS_CYCLE'
  | 'THEME_INHERITANCE_CYCLE'
  | 'THEME_EXTENDS_NOT_FOUND'
  | 'NULL_VALUE_IGNORED'
  | 'MODULE_OVERRIDE_BLOCKED_BY_HOST'
  | 'PROFILE_SCOPE_MISMATCH'
  | 'CUSTOMIZATION_BLOCKED_PROTECTED_NODE'
  | 'CUSTOMIZATION_BLOCKED_BY_POLICY'
  | 'ACTION_NOT_REGISTERED'
  | 'ACTION_BLOCKED_BY_HOST_POLICY'
  | 'CAPABILITY_MISSING'
  | 'CAPABILITY_UNAUTHORIZED'
  | 'VALIDATION_FAILED'
  | 'INVALID_IMPORT_PRESERVED_ACTIVE'
  | 'THEME_ID_RESERVED'
  | 'THEME_CATALOG_FULL'
  | 'UNKNOWN_FIELD_IGNORED'
  | 'UNSUPPORTED_SEMANTICS'
  | 'UNSUPPORTED_COMPONENT_TYPE'
  | 'REQUIRED_FEATURE_UNSUPPORTED'
  | 'REQUIRED_EXTENSION_UNSUPPORTED'
  | 'CUSTOM_PROPS_NOT_ALLOWED'
  | 'CUSTOM_PROPS_INVALID'
  | 'CUSTOM_PROPS_UNVERIFIED'
  | 'INPUT_DEFINITION_CONFLICT'
  | 'INPUT_FIELD_CONSTRAINT_IGNORED'
  | 'HIDDEN_POLICY_CONFLICT'
  | 'HIDDEN_VALUE_DROPPED'
  | 'INVALID_INPUT_DEFINITION'
  | 'STALE_DISPATCH'
  | 'ACTION_SOURCE_NOT_FOUND'
  | 'ACTION_SOURCE_UNAVAILABLE'
  | 'ACTION_SOURCE_DISABLED'
  | 'ACTION_SOURCE_MISMATCH'
  | 'SCREEN_DEGRADED'
  | 'ACTION_IN_FLIGHT'
  | 'ACTION_NOT_CONFIRMED'
  | 'CONFIRMATION_REQUIRED'
  | 'ACTION_HANDLER_FAILED'
  | 'THEME_SELECTION_IGNORED'
  | 'THEME_NOT_FOUND'
  | 'MISSING_TRANSLATION'
  | 'OPTION_SOURCE_MISSING'
  | 'UI_UNAVAILABLE'
  | 'DEPRECATED_FIELD'
  | 'DEFINITION_THEME_IGNORED';

export interface PteDiagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  path: string;
  message: string;
}

export function createDiagnostic(
  code: DiagnosticCode,
  severity: DiagnosticSeverity,
  path: string,
  message: string
): PteDiagnostic {
  return { code, severity, path, message };
}

export const DEFAULT_MAX_DIAGNOSTICS = 100;

/**
 * Bounds a diagnostic list (PTE-AUD-026). Errors are kept before warnings so a truncated
 * list never hides the reason a definition was rejected. A single DIAGNOSTICS_TRUNCATED
 * entry records how many were dropped.
 */
export function capDiagnostics(
  diagnostics: PteDiagnostic[],
  max: number = DEFAULT_MAX_DIAGNOSTICS
): PteDiagnostic[] {
  if (diagnostics.length <= max) {
    return diagnostics;
  }
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity !== 'error');
  const kept = [...errors, ...warnings].slice(0, Math.max(1, max - 1));
  const dropped = diagnostics.length - kept.length;
  kept.push(
    createDiagnostic(
      'DIAGNOSTICS_TRUNCATED',
      errors.length > 0 ? 'error' : 'warning',
      '$',
      `${dropped} further diagnostic(s) were omitted.`
    )
  );
  return kept;
}

export function hasErrors(diagnostics: readonly PteDiagnostic[]): boolean {
  return diagnostics.some((item) => item.severity === 'error');
}
