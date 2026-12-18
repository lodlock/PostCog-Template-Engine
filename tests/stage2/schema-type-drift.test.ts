// Stage 2 closeout (STAGE2-OBS-02): automated drift detection between the JSON Schemas and the
// hand-written TypeScript contracts in packages/schemas/src/types.ts.
//
// The TypeScript compiler API reads the exported root types. The test walks each JSON Schema
// alongside the matching type and reports every structural difference:
//   - a property present on only one side (where the schema forbids additional properties);
//   - a property required on one side and optional on the other;
//   - a string enum whose values differ from the TypeScript literal union;
//   - a primitive type mismatch (string, number, boolean, array, object).
// Differences that are deliberate are listed in KNOWN_DIFFERENCES with a reason. The test fails
// on any new difference and on any listed difference that no longer exists, so the list cannot
// go stale. Full type generation from the schemas remains a future improvement.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  POSTCOG_HOST_CONTEXT_JSON_SCHEMA,
  POSTCOG_THEME_JSON_SCHEMA,
  POSTCOG_UI_JSON_SCHEMA,
  POSTCOG_USER_JSON_SCHEMA,
} from '@postcog/schemas';

type JsonSchema = Record<string, any>;

const typesFile = path.resolve(__dirname, '../../packages/schemas/src/types.ts');
const program = ts.createProgram([typesFile], { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022 });
const checker = program.getTypeChecker();
const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(typesFile)!)!;
const exportsByName = new Map(checker.getExportsOfModule(moduleSymbol).map((s) => [s.name, s]));

function rootType(name: string): ts.Type {
  const symbol = exportsByName.get(name);
  if (!symbol) throw new Error(`types.ts does not export ${name}`);
  return checker.getDeclaredTypeOfSymbol(symbol);
}

function withoutNullish(type: ts.Type): ts.Type[] {
  const members = type.isUnion() ? type.types : [type];
  return members.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)));
}

function deref(schema: JsonSchema, root: JsonSchema): JsonSchema {
  let current = schema;
  while (current && typeof current.$ref === 'string') {
    const name = current.$ref.replace('#/$defs/', '');
    current = root.$defs?.[name];
    if (!current) throw new Error(`Unresolved $ref ${schema.$ref}`);
  }
  return current;
}

function kindOf(t: ts.Type): string {
  if (t.flags & (ts.TypeFlags.StringLike)) return 'string';
  if (t.flags & (ts.TypeFlags.NumberLike)) return 'number';
  if (t.flags & (ts.TypeFlags.BooleanLike)) return 'boolean';
  if (checker.isArrayType(t) || checker.isTupleType(t)) return 'array';
  if (t.flags & ts.TypeFlags.Unknown || t.flags & ts.TypeFlags.Any) return 'any';
  if (t.flags & ts.TypeFlags.Object) return 'object';
  return 'other';
}

function schemaKinds(schema: JsonSchema): string[] {
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  return types.map((k: string) => (k === 'integer' ? 'number' : k)).filter((k: string) => k !== 'null');
}

function objectMembers(t: ts.Type): ts.Type[] {
  return withoutNullish(t).filter((m) => kindOf(m) === 'object' || m.isIntersection());
}

function propertiesOf(types: ts.Type[]): Map<string, { optional: boolean; type: ts.Type }> {
  const out = new Map<string, { optional: boolean; type: ts.Type }>();
  for (const t of types) {
    for (const prop of checker.getPropertiesOfType(t)) {
      const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
      const type = checker.getTypeOfSymbol(prop);
      const existing = out.get(prop.name);
      out.set(prop.name, { optional: existing ? existing.optional && optional : optional, type });
    }
  }
  return out;
}

function compare(
  schemaIn: JsonSchema,
  type: ts.Type,
  at: string,
  root: JsonSchema,
  out: string[],
  seen: Map<JsonSchema, Set<number>>
): void {
  const schema = deref(schemaIn, root);
  if (!schema || typeof schema !== 'object') return;
  // Recursive definitions (component children, nested conditions) are compared once per pair.
  const typeId = (type as unknown as { id: number }).id;
  const seenTypes = seen.get(schema) ?? new Set<number>();
  if (seenTypes.has(typeId)) return;
  seenTypes.add(typeId);
  seen.set(schema, seenTypes);
  visited.push(at);

  const members = withoutNullish(type);
  if (members.length === 0) return;
  if (members.some((m) => kindOf(m) === 'any')) return;

  // Discriminated unions: match each oneOf branch to the TypeScript member with the same const.
  if (Array.isArray(schema.oneOf)) {
    for (const branchIn of schema.oneOf as JsonSchema[]) {
      const branch = deref(branchIn, root);
      const discriminant = Object.entries(branch.properties ?? {}).find(([, v]) => (v as JsonSchema).const !== undefined);
      if (!discriminant) continue;
      const [prop, { const: value }] = discriminant as [string, JsonSchema];
      const match = members.find((m) => {
        const p = m.getProperty(prop);
        if (!p) return false;
        const pt = checker.getTypeOfSymbol(p);
        return pt.isStringLiteral() && pt.value === value;
      });
      if (!match) out.push(`${at}: oneOf branch ${prop}="${value}" has no TypeScript union member`);
      else compare(branch, match, `${at}<${value}>`, root, out, seen);
    }
    return;
  }
  if (Array.isArray(schema.anyOf)) return; // value unions (primitives or arrays); checked by fixtures elsewhere

  const kinds = schemaKinds(schema);
  if (Array.isArray(schema.enum) && schema.enum.every((v: unknown) => typeof v === 'string')) {
    const literals = members.filter((m) => m.isStringLiteral()).map((m) => (m as ts.StringLiteralType).value);
    if (literals.length !== members.length) {
      out.push(`${at}: schema enum but TypeScript type is ${checker.typeToString(type)}`);
      return;
    }
    const schemaSet = new Set(schema.enum as string[]);
    const tsSet = new Set(literals);
    const onlySchema = [...schemaSet].filter((v) => !tsSet.has(v)).sort();
    const onlyTs = [...tsSet].filter((v) => !schemaSet.has(v)).sort();
    if (onlySchema.length) out.push(`${at}: enum values only in schema: ${onlySchema.join(', ')}`);
    if (onlyTs.length) out.push(`${at}: enum values only in TypeScript: ${onlyTs.join(', ')}`);
    return;
  }

  if (kinds.length === 1 && kinds[0] !== 'object') {
    const tsKinds = new Set(members.map(kindOf));
    if (!tsKinds.has(kinds[0]) || tsKinds.size > 1) {
      out.push(`${at}: schema type ${kinds[0]} but TypeScript type is ${checker.typeToString(type)}`);
      return;
    }
    if (kinds[0] === 'array' && schema.items) {
      const arrayType = members[0];
      const element = checker.getTypeArguments(arrayType as ts.TypeReference)[0];
      if (element) compare(schema.items, element, `${at}[]`, root, out, seen);
    }
    return;
  }

  if (kinds.includes('object') || schema.properties) {
    const objects = objectMembers(type);
    if (objects.length === 0) {
      out.push(`${at}: schema type object but TypeScript type is ${checker.typeToString(type)}`);
      return;
    }
    const tsProps = propertiesOf(objects);
    const schemaProps: Record<string, JsonSchema> = schema.properties ?? {};
    const required = new Set<string>(schema.required ?? []);
    const closed = schema.additionalProperties === false;

    for (const [name, propSchema] of Object.entries(schemaProps)) {
      const tsProp = tsProps.get(name);
      if (!tsProp) {
        out.push(`${at}.${name}: in schema, missing in TypeScript`);
        continue;
      }
      if (required.has(name) && tsProp.optional) out.push(`${at}.${name}: required in schema, optional in TypeScript`);
      if (!required.has(name) && !tsProp.optional) out.push(`${at}.${name}: optional in schema, required in TypeScript`);
      compare(propSchema, tsProp.type, `${at}.${name}`, root, out, seen);
    }
    if (closed && schema.properties) {
      for (const name of tsProps.keys()) {
        if (!(name in schemaProps)) out.push(`${at}.${name}: in TypeScript, not allowed by schema`);
      }
    }
    if (!schema.properties && schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      const index = objects.map((o) => checker.getIndexInfoOfType(o, ts.IndexKind.String)).find(Boolean);
      if (!index) out.push(`${at}: schema map but TypeScript type has no string index signature`);
      else compare(schema.additionalProperties, index.type, `${at}{}`, root, out, seen);
    }
  }
}

let visited: string[] = [];

function drift(schema: JsonSchema, typeName: string): string[] {
  const out: string[] = [];
  visited = [];
  compare(schema, rootType(typeName), typeName, schema, out, new Map());
  return [...new Set(out)].sort();
}

/**
 * Deliberate differences between a schema and its TypeScript contract, with the reason for each.
 * Remove an entry when the difference is resolved; the test fails if an entry no longer applies.
 */
const KNOWN_DIFFERENCES: Record<string, Record<string, string>> = {
  PostCogUiDefinition: {},
  PostCogThemeDefinition: {},
  PostCogUserCustomization: {},
  PostCogHostContextData: {},
};

const MIN_VISITED: Record<string, number> = {
  PostCogUiDefinition: 150,
  PostCogThemeDefinition: 60,
  PostCogUserCustomization: 30,
  PostCogHostContextData: 30,
};

const ROOTS: Array<[string, JsonSchema]> = [
  ['PostCogUiDefinition', POSTCOG_UI_JSON_SCHEMA as JsonSchema],
  ['PostCogThemeDefinition', POSTCOG_THEME_JSON_SCHEMA as JsonSchema],
  ['PostCogUserCustomization', POSTCOG_USER_JSON_SCHEMA as JsonSchema],
  ['PostCogHostContextData', POSTCOG_HOST_CONTEXT_JSON_SCHEMA as JsonSchema],
];

describe('JSON Schema and TypeScript contract drift', () => {
  it.each(ROOTS)('%s matches its JSON Schema apart from documented differences', (typeName, schema) => {
    const found = drift(schema, typeName);
    // Guard against a walker that silently stops descending.
    expect(visited.length).toBeGreaterThan(MIN_VISITED[typeName]);
    expect(found).toEqual(Object.keys(KNOWN_DIFFERENCES[typeName]).sort());
  });

  it('detects an injected difference (self-test)', () => {
    const tampered = JSON.parse(JSON.stringify(POSTCOG_THEME_JSON_SCHEMA));
    tampered.properties.extraFromSchema = { type: 'string' };
    tampered.required = [...tampered.required, 'extends'];
    tampered.properties.defaultAppearance = { type: 'string', enum: ['light', 'dark', 'sepia'] };
    const found = drift(tampered, 'PostCogThemeDefinition');
    expect(found).toContain('PostCogThemeDefinition.extraFromSchema: in schema, missing in TypeScript');
    expect(found).toContain('PostCogThemeDefinition.extends: required in schema, optional in TypeScript');
    expect(found).toContain('PostCogThemeDefinition.defaultAppearance: enum values only in schema: sepia');
  });

  it('detects differences deep inside nested and referenced definitions (self-test)', () => {
    const theme = JSON.parse(JSON.stringify(POSTCOG_THEME_JSON_SCHEMA));
    delete theme.properties.appearances.properties.light.properties.typography.properties.weights;
    theme.properties.appearances.properties.dark.properties.components.properties.button.properties.radiusKey.enum.push('xl');
    expect(drift(theme, 'PostCogThemeDefinition')).toEqual([
      'PostCogThemeDefinition.appearances.dark.components.button.radiusKey: enum values only in schema: xl',
      'PostCogThemeDefinition.appearances.light.typography.weights: in TypeScript, not allowed by schema',
    ]);

    const ui = JSON.parse(JSON.stringify(POSTCOG_UI_JSON_SCHEMA));
    ui.$defs.ComponentNode.properties.injectedProp = { type: 'string' };
    expect(drift(ui, 'PostCogUiDefinition').some((d) => d.endsWith('.injectedProp: in schema, missing in TypeScript'))).toBe(true);
  });
});

describe('emitted JSON Schema files', () => {
  const emitted: Array<[string, JsonSchema]> = [
    ['postcog.ui.schema.json', POSTCOG_UI_JSON_SCHEMA as JsonSchema],
    ['postcog.theme.schema.json', POSTCOG_THEME_JSON_SCHEMA as JsonSchema],
    ['postcog.user.schema.json', POSTCOG_USER_JSON_SCHEMA as JsonSchema],
    ['postcog.host-context.schema.json', POSTCOG_HOST_CONTEXT_JSON_SCHEMA as JsonSchema],
  ];
  it.each(emitted)('%s matches the schema exported from source (run npm run build to re-emit)', (file, schema) => {
    const onDisk = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../packages/schemas/schemas', file), 'utf8'));
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(schema)));
  });
});
