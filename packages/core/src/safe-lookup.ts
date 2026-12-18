/**
 * Own-property lookups for records whose keys come from untrusted definitions.
 *
 * Stable identifiers such as `toString`, `constructor` or `hasOwnProperty` are valid
 * ids under STABLE_ID_PATTERN. A plain `record[key]` or `key in record` lookup would
 * resolve them to inherited Object.prototype members (PTE-AUD-014). Every lookup of a
 * definition-supplied key in a plain object must go through these helpers.
 */
const hasOwnProperty = Object.prototype.hasOwnProperty;

export function hasOwn(record: object | null | undefined, key: string): boolean {
  return record !== null && record !== undefined && hasOwnProperty.call(record, key);
}

export function getOwn<T>(record: Record<string, T> | null | undefined, key: string): T | undefined {
  if (record === null || record === undefined) {
    return undefined;
  }
  return hasOwnProperty.call(record, key) ? record[key] : undefined;
}

/** Creates an object without a prototype, safe to index with untrusted keys. */
export function createNullRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}
