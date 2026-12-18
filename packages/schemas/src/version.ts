export const PTE_SCHEMA_VERSION = '1.0.0' as const;
export const SUPPORTED_SCHEMA_MAJOR = 1;
export const SUPPORTED_SCHEMA_MINOR = 0;

export const JSON_SCHEMA_DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema' as const;

/**
 * Stable identifier pattern used across screens, sections, fields, actions, and profiles.
 * Rejects spaces, path separators, quotes, and leading punctuation.
 */
export const STABLE_ID_PATTERN = '^[a-zA-Z][a-zA-Z0-9._-]{0,127}$';

/**
 * Vendor-namespaced custom component type format (e.g. "music:waveform-preview" or "org.postcog:terminal").
 */
export const CUSTOM_COMPONENT_TYPE_PATTERN = '^[a-z0-9-]+(\\.[a-z0-9-]+)*:[a-zA-Z0-9_-]+$';

/**
 * Extension property key format: either "x-<key>" or "<namespace>:<key>".
 */
export const EXTENSION_KEY_PATTERN = '^(x-[a-z0-9-]+|[a-z0-9-]+(\\.[a-z0-9-]+)*:[a-zA-Z0-9_-]+)$';

export const SEMVER_PATTERN = '^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?$';

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

export interface SchemaVersionCheckResult {
  compatible: boolean;
  parsed?: ParsedSemver;
  warning?: string;
  reason?: string;
}

const SEMVER_REGEX = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

/**
 * Parses a strict Semantic Versioning 2.0.0 string without build metadata.
 */
export function parseSemver(version: string): ParsedSemver | null {
  if (typeof version !== 'string') {
    return null;
  }
  const match = SEMVER_REGEX.exec(version.trim());
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
  };
}

/**
 * Evaluates schemaVersion compatibility against the current PTE engine version.
 * Major version mismatches are rejected; newer minor versions run with a warning.
 */
export function checkSchemaVersionCompatibility(version: unknown): SchemaVersionCheckResult {
  if (typeof version !== 'string' || version.trim().length === 0) {
    return {
      compatible: false,
      reason: 'Missing or non-string schemaVersion.',
    };
  }
  const parsed = parseSemver(version);
  if (!parsed) {
    return {
      compatible: false,
      reason: `Invalid semantic version "${version}". Expected MAJOR.MINOR.PATCH.`,
    };
  }
  if (parsed.major !== SUPPORTED_SCHEMA_MAJOR) {
    return {
      compatible: false,
      parsed,
      reason: `Unsupported schema major version ${parsed.major} (engine supports ${SUPPORTED_SCHEMA_MAJOR}.x).`,
    };
  }
  if (parsed.minor > SUPPORTED_SCHEMA_MINOR) {
    return {
      compatible: true,
      parsed,
      warning: `Schema version ${version} has a newer minor version than engine ${PTE_SCHEMA_VERSION}; unknown optional extensions may be ignored.`,
    };
  }
  return {
    compatible: true,
    parsed,
  };
}
