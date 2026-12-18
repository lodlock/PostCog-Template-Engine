#!/usr/bin/env node
// Checks the Metro isolation settings (Stage 3A, proposal §3A.6) without bundling:
// - the harness and its node_modules are never blocked (both separators, mixed case on Windows);
// - repository packages/, examples/ and node_modules of the base checkout and of the Stage 3
//   worktree are blocked, and so is every sibling worktree;
// - watchFolders, nodeModulesPaths, the cache locations and the port are as documented.
'use strict';

const path = require('node:path');

const config = require('../metro.config.js');
const { HARNESS_ROOT, WORKTREE_ROOT, BASE_CHECKOUT, BLOCKED, METRO_DIR, METRO_VERSIONS } = config.__harness;
const blockList = config.resolver.blockList;
const isBlocked = (p) => blockList.some((re) => re.test(p));

function variants(p) {
  const out = [p, p.replace(/\\/g, '/')];
  if (process.platform === 'win32') out.push(p.toUpperCase(), p.toLowerCase().replace(/\\/g, '/'));
  return out;
}

const mustPass = [
  path.join(HARNESS_ROOT, 'index.ts'),
  path.join(HARNESS_ROOT, 'src', 'App.tsx'),
  path.join(HARNESS_ROOT, 'src', 'fixtures', 'music-studio.ui.json'),
  path.join(HARNESS_ROOT, 'node_modules', 'react', 'index.js'),
  path.join(HARNESS_ROOT, 'node_modules', 'react-native', 'index.js'),
  path.join(HARNESS_ROOT, 'node_modules', '@postcog', 'renderer-react-native', 'dist', 'index.js'),
  path.join(HARNESS_ROOT, 'node_modules', 'expo', 'node_modules', 'x', 'index.js'),
];
const mustBlock = [
  path.join(WORKTREE_ROOT, 'node_modules', 'react', 'index.js'),
  path.join(WORKTREE_ROOT, 'packages', 'core', 'src', 'index.ts'),
  path.join(WORKTREE_ROOT, 'packages', 'core', 'dist', 'index.js'),
  path.join(WORKTREE_ROOT, 'examples', 'standalone-demo', 'src', 'index.ts'),
  path.join(BASE_CHECKOUT, 'node_modules', 'react', 'index.js'),
  path.join(BASE_CHECKOUT, 'packages', 'core', 'src', 'index.ts'),
  path.join(BASE_CHECKOUT, 'examples', 'dev-preview', 'src', 'main.tsx'),
  ...BLOCKED.filter((b) => b.reason === 'sibling worktree').map((b) => path.join(b.dir, 'packages', 'core', 'src', 'index.ts')),
];
// A path that merely shares a prefix with a blocked folder must not be blocked.
const prefixLookalikes = [path.join(HARNESS_ROOT, 'node_modules', 'packages-lookalike', 'index.js')];

const problems = [];
for (const p of [...mustPass, ...prefixLookalikes]) for (const v of variants(p)) if (isBlocked(v)) problems.push(`blocked but must be visible: ${v}`);
for (const p of mustBlock) for (const v of variants(p)) if (!isBlocked(v)) problems.push(`visible but must be blocked: ${v}`);

const expectSame = (label, actual, expected) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) problems.push(`${label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
};
expectSame('projectRoot', config.projectRoot, HARNESS_ROOT);
expectSame('watchFolders', config.watchFolders, [HARNESS_ROOT]);
expectSame('nodeModulesPaths', config.resolver.nodeModulesPaths, [path.join(HARNESS_ROOT, 'node_modules')]);
expectSame('server.port', config.server.port, 8090);
expectSame('fileMapCacheDirectory', config.fileMapCacheDirectory, path.join(HARNESS_ROOT, '.metro-cache', 'file-map'));
const storeRoot = config.cacheStores?.[0]?.root ?? config.cacheStores?.[0]?._root;
if (storeRoot && path.resolve(storeRoot) !== path.join(HARNESS_ROOT, '.metro-cache', 'transform')) problems.push(`cache store root ${storeRoot}`);

// The cache store's Metro must be the Metro the Expo CLI bundles with (@expo/cli -> @expo/metro -> metro).
const dirOf = (request, from) => path.dirname(require.resolve(`${request}/package.json`, { paths: [from] }));
const cliMetro = dirOf('metro', dirOf('@expo/metro', dirOf('@expo/cli', dirOf('expo', HARNESS_ROOT))));
if (path.resolve(cliMetro) !== path.resolve(METRO_DIR)) problems.push(`@expo/cli bundles with ${cliMetro}, config uses ${METRO_DIR}`);

console.log(
  JSON.stringify(
    {
      harness: HARNESS_ROOT,
      worktree: WORKTREE_ROOT,
      baseCheckout: BASE_CHECKOUT,
      blocked: BLOCKED.map((b) => ({ dir: b.dir, reason: b.reason })),
      checked: { visible: mustPass.length + prefixLookalikes.length, blocked: mustBlock.length },
      bundlingMetro: { dir: path.relative(HARNESS_ROOT, METRO_DIR), ...METRO_VERSIONS },
    },
    null,
    2
  )
);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('PTE_METRO_CONFIG ok');
