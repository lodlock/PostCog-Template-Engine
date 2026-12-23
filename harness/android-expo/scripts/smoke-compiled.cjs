#!/usr/bin/env node
'use strict';
/**
 * Behavioral smoke test of the INSTALLED, COMPILED PTE packages (Stage 3B).
 *
 * The Stage 3A stale-dist incident showed that source-level tests and archive integrity checks
 * cannot detect compiled output that is older than the source. This script executes
 * <harness>/node_modules/@postcog/<pkg>/dist/*.js directly and fails if any PTE module is
 * resolved from anywhere else (the TypeScript sources, the monorepo's workspace links, or another
 * installed copy). It is deliberately focused; the full suite runs against the source.
 *
 * Covers: public exports, slider quantization (the corrected behavior), read-only behavior,
 * schema validation and presentation resolution, and persistence API availability.
 *
 * Usage (from the harness, after `npm ci` and verify:packed):  node scripts/smoke-compiled.cjs
 * Writes artifacts/reports/smoke-compiled-<UTC time>.json, never over an existing report. Exit code 0 only when every check passes.
 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const HARNESS = path.resolve(__dirname, '..');
const WORKTREE = path.resolve(HARNESS, '..', '..');
const HARNESS_NM = path.join(HARNESS, 'node_modules');
const PTE_INSTALLED = path.join(HARNESS_NM, '@postcog');
const RN_STUB = path.join(__dirname, 'lib', 'rn-node-stub.cjs');
const PACKAGES = ['schemas', 'core', 'persistence', 'components-react-native', 'renderer-react-native'];
const FORBIDDEN = [
  path.join(WORKTREE, 'packages'),
  path.join(WORKTREE, 'examples'),
  path.join(WORKTREE, 'node_modules', '@postcog'),
];

const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const under = (file, dir) => {
  const rel = path.relative(norm(dir), norm(file));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
};

// --- resolution guard -------------------------------------------------------------------------
const violations = [];
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function resolveGuarded(request, parent, isMain, options) {
  let resolved;
  if (request === 'react-native') {
    resolved = RN_STUB;
  } else if (request === 'react' || request.startsWith('react/') || request.startsWith('@postcog/')) {
    // One React (the harness copy that the APK bundles) and PTE only from the harness install.
    resolved = originalResolve.call(this, request, parent, isMain, { paths: [HARNESS] });
  } else {
    resolved = originalResolve.call(this, request, parent, isMain, options);
  }
  const target = real(resolved);
  for (const dir of FORBIDDEN) {
    if (under(target, dir)) {
      violations.push({ request, from: parent && parent.filename, resolved: target });
      throw new Error(`smoke-compiled: "${request}" resolved to a forbidden location: ${target}`);
    }
  }
  if (request.startsWith('@postcog/') && !under(target, PTE_INSTALLED)) {
    violations.push({ request, resolved: target });
    throw new Error(`smoke-compiled: "${request}" did not resolve to the harness install: ${target}`);
  }
  return resolved;
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// --- tiny check runner ------------------------------------------------------------------------
const results = [];
function check(group, name, fn) {
  try {
    fn();
    results.push({ group, name, ok: true });
  } catch (error) {
    results.push({ group, name, ok: false, error: String((error && error.message) || error) });
  }
}
async function checkAsync(group, name, fn) {
  try {
    await fn();
    results.push({ group, name, ok: true });
  } catch (error) {
    results.push({ group, name, ok: false, error: String((error && error.message) || error) });
  }
}
function eq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label || 'value'}: expected ${e}, got ${a}`);
}
function ok(condition, label) {
  if (!condition) throw new Error(label);
}

async function main() {
  // Load every package through the guard.
  const pkgs = {};
  for (const p of PACKAGES) pkgs[p] = require(`@postcog/${p}`);
  const testing = require('@postcog/persistence/testing');
  const React = require('react');
  // react-test-renderer is a test tool from the monorepo root (not shipped); its own `react`
  // import is redirected to the harness copy by the guard.
  const TestRenderer = require(require.resolve('react-test-renderer', { paths: [WORKTREE] }));
  const { act } = TestRenderer;
  const { schemas, core, persistence } = { schemas: pkgs.schemas, core: pkgs.core, persistence: pkgs.persistence };
  const components = pkgs['components-react-native'];
  const renderer = pkgs['renderer-react-native'];

  // 1. Public exports ----------------------------------------------------------------------------
  const expected = {
    schemas: ['PTE_SCHEMA_VERSION', 'POSTCOG_UI_JSON_SCHEMA', 'POSTCOG_UI_SCHEMA_ID', 'BUILT_IN_COMPONENT_TYPES', 'checkSchemaVersionCompatibility', 'parseSemver'],
    core: ['validateUiDefinition', 'validateUserCustomization', 'validateThemeDefinition', 'resolvePresentationTree', 'resolveTheme', 'validateScreenFields', 'createStandaloneHostContext', 'createHostedContext', 'PteConfigurationStore', 'dispatchDeclarativeAction'],
    persistence: ['createPteRepository', 'PTE_EXPORT_FORMAT', 'PTE_RECORD_FORMAT_VERSION', 'DEFAULT_MAX_RECORD_BYTES'],
    'components-react-native': ['createDefaultComponentRegistry', 'PteSlider', 'quantize', 'valueFromX', 'fractionFromX', 'decideAxis', 'stepDecimals', 'SLIDER_AXIS_SLOP', 'PteComponentErrorBoundary', 'resolveMinTouchTarget'],
    'renderer-react-native': ['PteRenderer'],
  };
  for (const [p, names] of Object.entries(expected)) {
    check('exports', `@postcog/${p} exposes ${names.length} public names`, () => {
      const missing = names.filter((n) => pkgs[p][n] === undefined);
      eq(missing, [], 'missing exports');
    });
  }
  check('exports', '@postcog/persistence/testing subpath', () => ok(typeof testing.createInMemoryStorageAdapter === 'function', 'createInMemoryStorageAdapter missing'));
  check('exports', '@postcog/schemas/schemas/* JSON files ship', () => {
    const file = require.resolve('@postcog/schemas/schemas/postcog.ui.schema.json', { paths: [HARNESS] });
    ok(under(real(file), PTE_INSTALLED), 'schema JSON not from the harness install');
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(JSON.stringify(json).includes('"readOnly"'), 'published UI JSON schema lacks field.readOnly');
  });
  check('exports', 'schema version is 1.1.0', () => eq(schemas.PTE_SCHEMA_VERSION, '1.1.0'));

  // 2. Slider quantization (the behavior the stale dist got wrong) ------------------------------
  const q = components.quantize;
  const cases = [
    [[37.4, 0, 100, 1], 37], [[37.5, 0, 100, 5], 40], [[-5, 0, 100, 1], 0], [[150, 0, 100, 1], 100],
    [[9.4, 0, 10, 3], 9], [[9.6, 0, 10, 3], 10], [[10, 0, 10, 3], 10],
    [[0.1, -1, 1, 0.25], 0], [[-0.62, -1, 1, 0.25], -0.5], [[0.7, -0.3, 1, 0.1], 0.7],
    [[0.30000000000000004, 0, 1, 0.1], 0.3], [[-2.35, -5, -1, 0.5], -2.5], [[1.23456, 0, 2, 0.001], 1.235],
  ];
  for (const [args, want] of cases) {
    check('slider-quantize', `quantize(${args.join(', ')}) = ${want}`, () => eq(q(...args), want));
  }
  check('slider-quantize', 'valueFromX mirrors in RTL and refuses an unmeasured track', () => {
    eq(components.valueFromX(50, 200, 0, 100, 1, false), 25);
    eq(components.valueFromX(50, 200, 0, 100, 1, true), 75);
    eq(components.valueFromX(50, 0, 0, 100, 1, false), undefined);
  });
  check('slider-quantize', 'axis decision honours the slop', () => {
    eq(components.decideAxis(components.SLIDER_AXIS_SLOP - 1, 0), 'undecided');
    eq(components.decideAxis(components.SLIDER_AXIS_SLOP, 0), 'horizontal');
    eq(components.decideAxis(2, 9), 'vertical');
  });

  // 3. Schema validation and presentation resolution --------------------------------------------
  const fixture = (name) => fs.readFileSync(path.join(HARNESS, 'src', 'fixtures', name), 'utf8');
  const hostContext = core.createStandaloneHostContext({ profileId: 'profile.smoke' });
  const ui = (children) => ({
    schemaVersion: '1.1.0', id: 'smoke.ui', kind: 'module', moduleId: 'smoke.module', title: 'Smoke', version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [{ id: 's.main', route: '/main', title: 'Main', children }],
  });
  const walk = (tree) => {
    const out = [];
    const visit = (list) => list.forEach((n) => { out.push(n); visit(n.children); });
    tree.screens.forEach((s) => visit(s.children));
    return out;
  };
  check('schema-and-presentation', 'shipped template validates and resolves', () => {
    const result = core.validateUiDefinition(fixture('music-studio.ui.json'));
    ok(result.valid, `template invalid: ${JSON.stringify(result.diagnostics.slice(0, 3))}`);
    const tree = core.resolvePresentationTree({ ui: result.value, hostContext, state: {} });
    ok(walk(tree).length > 10, 'too few resolved nodes');
    ok(walk(tree).every((n) => !('readOnly' in n)), 'a node without readOnly resolved a readOnly key');
  });
  check('schema-and-presentation', 'default user customization and themes validate', () => {
    ok(core.validateUserCustomization(fixture('music-studio.default-user.json')).valid, 'customization invalid');
    for (const t of ['postcog-default-dark', 'postcog-default-light', 'postcog-high-contrast', 'postcog-ocean-studio']) {
      ok(core.validateThemeDefinition(fixture(`${t}.theme.json`)).valid, `${t} invalid`);
    }
  });
  check('schema-and-presentation', 'unsupported major version is rejected', () => {
    ok(!core.validateUiDefinition({ ...ui([]), schemaVersion: '2.0.0' }).valid, '2.0.0 accepted');
  });
  check('schema-and-presentation', 'field.readOnly: boolean accepted, non-boolean rejected', () => {
    ok(core.validateUiDefinition(ui([{ id: 'n.t', type: 'text-input', field: { stateKey: 't', readOnly: true } }])).valid, 'readOnly true rejected');
    ok(!core.validateUiDefinition(ui([{ id: 'n.t', type: 'text-input', field: { stateKey: 't', readOnly: 'yes' } }])).valid, 'readOnly "yes" accepted');
  });
  check('schema-and-presentation', 'readOnly resolves independently of enabled and protection', () => {
    const tree = core.resolvePresentationTree({
      ui: ui([
        { id: 'n.ro', type: 'text-input', field: { stateKey: 'ro', readOnly: true } },
        { id: 'n.ed', type: 'text-input', field: { stateKey: 'ed' } },
        { id: 'n.off', type: 'text-input', field: { stateKey: 'off', readOnly: true }, enabledWhen: { kind: 'truthy', stateKey: 'gate' } },
      ]),
      hostContext,
      state: { gate: false },
    });
    const byId = Object.fromEntries(walk(tree).map((n) => [n.spec.id, n]));
    eq([byId['n.ro'].readOnly, byId['n.ro'].enabled, byId['n.ro'].protectedFromHiding], [true, true, byId['n.ed'].protectedFromHiding]);
    ok(!('readOnly' in byId['n.ed']), 'editable node has readOnly');
    eq([byId['n.off'].readOnly, byId['n.off'].enabled, byId['n.off'].disabledByReason], [true, false, 'condition']);
  });

  // 4. Read-only behavior in the compiled components and renderer -------------------------------
  const render = (children, state) => {
    let r;
    const commits = [];
    act(() => {
      r = TestRenderer.create(
        React.createElement(renderer.PteRenderer, {
          ui: ui(children), hostContext, state,
          onStateChange: (k, v) => commits.push([k, v]),
          onDispatchAction: () => {},
        })
      );
    });
    const find = (id) => r.root.find((n) => typeof n.type === 'string' && n.props.testID === id);
    return { r, find, commits };
  };
  check('read-only', 'read-only text, toggle, select and slider refuse user input', () => {
    const { find, commits } = render(
      [
        { id: 'n.t', type: 'text-input', field: { stateKey: 't', readOnly: true } },
        { id: 'n.g', type: 'toggle', field: { stateKey: 'g', readOnly: true } },
        { id: 'n.o', type: 'select', field: { stateKey: 'o', readOnly: true, options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } },
        { id: 'n.s', type: 'slider', field: { stateKey: 's', min: 0, max: 10, step: 1, readOnly: true } },
      ],
      { t: 'x', g: false, o: 'a', s: 4 }
    );
    eq(find('pte-input-n.t').props.editable, false, 'text editable');
    eq(find('pte-switch-n.g').props.disabled, true, 'switch disabled');
    eq(find('pte-select-opt-n.o-b').props.disabled, true, 'option disabled');
    eq(find('pte-slider-n.s').props.accessibilityValue.now, 4, 'slider value shown');
    eq(find('pte-slider-n.s').props.accessibilityActions, [], 'slider adjust actions');
    eq([find('pte-slider-inc-n.s').props.disabled, find('pte-slider-dec-n.s').props.disabled], [true, true], 'slider buttons');
    act(() => find('pte-select-opt-n.o-b').props.onPress());
    act(() => find('pte-slider-n.s').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    eq(commits, [], 'commits from read-only controls');
  });
  check('read-only', 'editable controls (readOnly omitted) still commit', () => {
    const { find, commits } = render(
      [
        { id: 'n.o', type: 'select', field: { stateKey: 'o', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] } },
        { id: 'n.s', type: 'slider', field: { stateKey: 's', min: 0, max: 10, step: 3 } },
      ],
      { o: 'a', s: 9 }
    );
    eq(find('pte-select-opt-n.o-b').props.disabled, false, 'option disabled');
    act(() => find('pte-select-opt-n.o-b').props.onPress());
    act(() => find('pte-slider-n.s').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    // From 9 with step 3 and max 10, increment reaches max 10 (the corrected quantization).
    eq(commits, [['o', 'b'], ['s', 10]], 'commits');
  });
  check('read-only', 'the host can still set a read-only value', () => {
    const children = [{ id: 'n.s', type: 'slider', field: { stateKey: 's', min: 0, max: 10, readOnly: true } }];
    const { r, find } = render(children, { s: 2 });
    act(() =>
      r.update(React.createElement(renderer.PteRenderer, { ui: ui(children), hostContext, state: { s: 7 }, onStateChange: () => {}, onDispatchAction: () => {} }))
    );
    eq(find('pte-slider-n.s').props.accessibilityValue.now, 7);
  });

  // 5. Persistence API availability ------------------------------------------------------------
  await checkAsync('persistence', 'repository save, load, export and import round trip', async () => {
    const adapter = testing.createInMemoryStorageAdapter();
    const repo = persistence.createPteRepository({ adapter });
    ok(['single-writer', 'atomic-compare-and-set'].includes(repo.writeProtection), 'writeProtection');
    const a = repo.activateProfile('profile.a');
    const saved = await a.saveCustomization({ schemaVersion: '1.1.0', profileId: 'profile.a', global: { density: 'compact' } });
    ok(saved.ok, `save failed: ${JSON.stringify(saved.problems)}`);
    const loaded = await a.loadCustomization();
    eq([loaded.status, loaded.value && loaded.value.global.density], ['ok', 'compact']);
    const exported = await a.exportProfile();
    ok(exported.ok && exported.json.includes(persistence.PTE_EXPORT_FORMAT), 'export failed');
    const b = repo.activateProfile('profile.b');
    ok(!a.isCurrent(), 'old handle still current');
    eq((await a.loadCustomization()).problems.map((p) => p.code), ['STALE_PROFILE'], 'stale handle');
    const imported = await b.importProfile(exported.json);
    ok(imported.ok !== false, `import failed: ${JSON.stringify(imported)}`);
  });

  // --- provenance audit of everything that was loaded ------------------------------------------
  const loaded = Object.keys(require.cache).map(real);
  const pte = loaded.filter((f) => /[\\/]@postcog[\\/]/.test(f) || under(f, path.join(WORKTREE, 'packages')));
  const perPackage = Object.fromEntries(PACKAGES.map((p) => [p, pte.filter((f) => under(f, path.join(PTE_INSTALLED, p, 'dist'))).length]));
  check('provenance', 'every loaded PTE module is compiled output from the harness install', () => {
    const outside = pte.filter((f) => !PACKAGES.some((p) => under(f, path.join(PTE_INSTALLED, p, 'dist'))));
    eq(outside, [], 'PTE modules loaded from elsewhere');
    ok(pte.every((f) => f.endsWith('.js')), 'a non-JS PTE module was loaded');
  });
  check('provenance', 'all five packages were executed', () => {
    eq(PACKAGES.filter((p) => !(perPackage[p] > 0)), [], 'packages with no loaded module');
  });
  check('provenance', 'one React, from the harness, matching react-test-renderer', () => {
    const reacts = [...new Set(loaded.filter((f) => /[\\/]node_modules[\\/]react[\\/]/.test(f)).map((f) => f.replace(/([\\/]node_modules[\\/]react)[\\/].*$/, '$1')))];
    eq(reacts.map((d) => under(d, HARNESS_NM)), [true], 'react roots');
    const rv = require(path.join(HARNESS_NM, 'react', 'package.json')).version;
    const tv = require(require.resolve('react-test-renderer/package.json', { paths: [WORKTREE] })).version;
    eq(rv, tv, 'react vs react-test-renderer');
  });
  check('provenance', 'react-native was the Node stub, never the real package', () => {
    ok(!loaded.some((f) => /[\\/]node_modules[\\/]react-native[\\/]/.test(f)), 'real react-native loaded');
  });
  check('provenance', 'no resolution violations', () => eq(violations, []));
  // Self-test of the guard: the monorepo's workspace link and the TypeScript source must be refused.
  check('provenance', 'guard refuses the workspace link and the TypeScript source', () => {
    const attempts = [
      path.join(WORKTREE, 'node_modules', '@postcog', 'core'),
      path.join(WORKTREE, 'packages', 'core', 'src', 'index.ts'),
      path.join(WORKTREE, 'packages', 'core', 'dist', 'index.js'),
    ];
    const before = violations.length;
    const refused = attempts.filter((target) => {
      try {
        require(target);
        return false;
      } catch (error) {
        return /forbidden location/.test(String(error && error.message));
      }
    });
    violations.splice(before); // deliberate attempts are not real violations
    eq(refused.length, attempts.length, 'refused attempts');
  });

  const manifest = JSON.parse(fs.readFileSync(path.join(HARNESS, 'vendor', 'pte', 'manifest.json'), 'utf8'));
  const failed = results.filter((r) => !r.ok);
  const report = {
    tool: 'smoke-compiled',
    generatedAt: new Date().toISOString(),
    node: process.version,
    packedSourceCommit: manifest.sourceCommit,
    archives: manifest.packages ? manifest.packages.map((p) => ({ name: p.name, sha256: p.sha256 })) : undefined,
    loadedModulesPerPackage: perPackage,
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
  const out = path.join(HARNESS, 'artifacts', 'reports', `smoke-compiled-${report.generatedAt.replace(/[-:.]/g, '')}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} [${r.group}] ${r.name}${r.ok ? '' : ` — ${r.error}`}`);
  console.log(`loaded compiled modules per package: ${JSON.stringify(perPackage)}`);
  console.log(`${report.passed}/${report.total} passed; report: ${path.relative(HARNESS, out)}`);
  if (failed.length) {
    process.exitCode = 1;
  } else {
    console.log('PTE_COMPILED_SMOKE ok');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
