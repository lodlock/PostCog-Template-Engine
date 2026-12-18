'use strict';
// Runs inside the packed consumer project. Every @postcog import must resolve to the
// installed tarball contents (node_modules/@postcog/*/dist), never to workspace sources.
const assert = require('node:assert/strict');
const path = require('node:path');

const consumerRoot = process.cwd();
const results = {};

function resolvedFromConsumer(specifier) {
  const resolved = require.resolve(specifier, { paths: [consumerRoot] });
  const inConsumer = resolved.startsWith(path.join(consumerRoot, 'node_modules'));
  assert.ok(inConsumer, `${specifier} resolved outside the consumer: ${resolved}`);
  assert.ok(!resolved.includes(`${path.sep}src${path.sep}`), `${specifier} resolved to source: ${resolved}`);
  return resolved;
}

for (const spec of [
  '@postcog/schemas',
  '@postcog/core',
  '@postcog/persistence',
  '@postcog/persistence/testing',
  '@postcog/components-react-native',
  '@postcog/renderer-react-native',
  '@postcog/schemas/schemas/postcog.ui.schema.json',
  '@postcog/core/package.json',
]) {
  results[spec] = path.relative(consumerRoot, resolvedFromConsumer(spec)).split(path.sep).join('/');
}

// Core must load without React.
const before = new Set(Object.keys(require.cache));
const core = require('@postcog/core');
const loadedByCore = Object.keys(require.cache).filter((k) => !before.has(k));
assert.ok(!loadedByCore.some((k) => /[\\/]node_modules[\\/]react[\\/]/.test(k)), 'core pulled in react');
assert.equal(typeof core.validateUiDefinition, 'function');

// Persistence loads without React and round-trips through a host adapter.
const beforePersistence = new Set(Object.keys(require.cache));
const persistence = require('@postcog/persistence');
const { createInMemoryStorageAdapter } = require('@postcog/persistence/testing');
assert.ok(
  !Object.keys(require.cache).filter((k) => !beforePersistence.has(k)).some((k) => /[\\/]node_modules[\\/]react[\\/]/.test(k)),
  'persistence pulled in react'
);
const persistencePromise = (async () => {
  const handle = persistence.createPteRepository({ adapter: createInMemoryStorageAdapter() }).activateProfile('packed');
  const saved = await handle.saveCustomization({ schemaVersion: '1.1.0', profileId: 'packed', global: { density: 'compact' } });
  assert.equal(saved.ok, true, JSON.stringify(saved.problems));
  const loaded = await handle.loadCustomization();
  assert.equal(loaded.status, 'ok');
  return loaded.revision;
})();

const schemas = require('@postcog/schemas');
const template = require('./template.ui.json');
const validation = core.validateUiDefinition(JSON.stringify(template));
assert.equal(validation.valid, true, JSON.stringify(validation.diagnostics));
results.schemaVersion = schemas.PTE_SCHEMA_VERSION;

// Renderer from the packed dist on the installed React runtime.
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { PteRenderer } = require('@postcog/renderer-react-native');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const silenced = console.error;
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].startsWith('react-test-renderer is deprecated')) return;
  silenced(...args);
};

function Harness() {
  const [state, setState] = React.useState({});
  return React.createElement(PteRenderer, {
    ui: validation.value,
    hostContext: core.createStandaloneHostContext({ profileId: 'packed' }),
    state,
    onStateChange: (k, v) => setState((prev) => ({ ...prev, [k]: v })),
    onDispatchAction: () => {},
  });
}

let renderer;
TestRenderer.act(() => {
  renderer = TestRenderer.create(React.createElement(Harness));
});
const input = renderer.root.findByProps({ testID: 'pte-input-n.prompt' });
TestRenderer.act(() => input.props.onChangeText('hello'));
assert.equal(renderer.root.findByProps({ testID: 'pte-input-n.prompt' }).props.value, 'hello');
results.reactVersion = React.version;
results.rendered = true;

persistencePromise.then(
  (revision) => {
    results.persistenceRevision = revision;
    console.log('[PTE_PACKED_SMOKE]', JSON.stringify(results));
  },
  (error) => {
    console.error(error);
    process.exitCode = 1;
  }
);
