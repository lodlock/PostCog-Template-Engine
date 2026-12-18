// Metro configuration for the PTE Android harness (Stage 3A, docs/stage3/STAGE3_ENVIRONMENT_PROPOSAL.md §3A.6).
//
// Goals:
// - The harness sources and the harness's own node_modules are the only modules Metro can see.
// - PTE resolves only from the installed packed tarballs (node_modules/@postcog/*), never from
//   the repository's packages/ sources.
// - Nothing is resolved from the PTE root node_modules, the base checkout or sibling worktrees.
//
// The block list is built from absolute directories. It must never match the harness itself,
// which lives inside the Stage 3 worktree (<base>/.worktrees/<name>/harness/android-expo); the
// config throws at load time if a pattern would block it.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const HARNESS_ROOT = __dirname;
const WORKTREE_ROOT = path.resolve(HARNESS_ROOT, '..', '..');
const IS_WINDOWS = process.platform === 'win32';

/** The base checkout: the folder that holds .worktrees/, or the worktree itself when it is the base. */
function findBaseCheckout(worktreeRoot) {
  const parent = path.dirname(worktreeRoot);
  return path.basename(parent) === '.worktrees' ? path.dirname(parent) : worktreeRoot;
}
const BASE_CHECKOUT = findBaseCheckout(WORKTREE_ROOT);

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A pattern that matches `dir` and everything under it, written with either path separator and,
 * on Windows, case-insensitively (drive letters and folders are not case-sensitive there).
 */
function directoryPattern(dir) {
  const resolved = path.resolve(dir);
  const segments = resolved.split(/[\\/]+/).filter(Boolean);
  const leading = /^[\\/]/.test(resolved) ? '[\\\\/]' : '';
  const body = segments.map(escapeRegExp).join('[\\\\/]+');
  return new RegExp(`^${leading}${body}(?:[\\\\/].*)?$`, IS_WINDOWS ? 'i' : '');
}

function samePath(a, b) {
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return IS_WINDOWS ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

/** Directories Metro must never read, with the reason for each. */
function blockedDirectories() {
  const blocked = [];
  const roots = samePath(BASE_CHECKOUT, WORKTREE_ROOT) ? [WORKTREE_ROOT] : [BASE_CHECKOUT, WORKTREE_ROOT];
  for (const root of roots) {
    for (const name of ['node_modules', 'packages', 'examples', '.compat', '.pack', 'dist']) {
      blocked.push({ dir: path.join(root, name), reason: `repository ${name}` });
    }
  }
  const worktreesDir = path.join(BASE_CHECKOUT, '.worktrees');
  if (fs.existsSync(worktreesDir)) {
    for (const entry of fs.readdirSync(worktreesDir, { withFileTypes: true })) {
      const sibling = path.join(worktreesDir, entry.name);
      if (entry.isDirectory() && !samePath(sibling, WORKTREE_ROOT)) {
        blocked.push({ dir: sibling, reason: 'sibling worktree' });
      }
    }
  }
  return blocked;
}

const BLOCKED = blockedDirectories();
const BLOCK_LIST = BLOCKED.map((b) => directoryPattern(b.dir));

// Fail closed if any pattern would hide the harness or its dependencies.
for (const probe of [
  path.join(HARNESS_ROOT, 'index.ts'),
  path.join(HARNESS_ROOT, 'src', 'App.tsx'),
  path.join(HARNESS_ROOT, 'node_modules', 'react', 'index.js'),
  path.join(HARNESS_ROOT, 'node_modules', '@postcog', 'core', 'dist', 'index.js'),
]) {
  for (const variant of [probe, probe.replace(/\\/g, '/')]) {
    const hit = BLOCK_LIST.find((re) => re.test(variant));
    if (hit) throw new Error(`metro.config.js: block pattern ${hit} would hide the harness path ${variant}`);
  }
}

const config = getDefaultConfig(HARNESS_ROOT);

config.projectRoot = HARNESS_ROOT;
config.watchFolders = [HARNESS_ROOT];
config.resolver = {
  ...config.resolver,
  // Only the harness's own node_modules. Hierarchical lookup stays on so nested
  // node_modules inside the harness resolve; parent folders are outside watchFolders
  // and on the block list, so a lookup that escapes the harness fails instead of bundling.
  nodeModulesPaths: [path.join(HARNESS_ROOT, 'node_modules')],
  disableHierarchicalLookup: false,
  blockList: BLOCK_LIST,
};

// The harness contains two Metro versions: the one Expo's CLI bundles with (nested under
// node_modules/expo, via @expo/metro-config) and an older one used by other tooling at the top
// level. The cache store must come from the bundling Metro, so resolve metro-cache next to the
// metro that @expo/metro-config itself loads, and fail if the versions disagree.
const dirOf = (request, from) => path.dirname(require.resolve(`${request}/package.json`, { paths: [from] }));
const EXPO_DIR = dirOf('expo', HARNESS_ROOT);
const EXPO_METRO_CONFIG_DIR = dirOf('@expo/metro-config', EXPO_DIR);
const METRO_DIR = dirOf('metro', EXPO_METRO_CONFIG_DIR);
const METRO_CACHE_DIR = dirOf('metro-cache', METRO_DIR);
const versionOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
const METRO_VERSIONS = { metro: versionOf(METRO_DIR), metroCache: versionOf(METRO_CACHE_DIR), expoMetroConfig: versionOf(EXPO_METRO_CONFIG_DIR) };
if (METRO_VERSIONS.metro !== METRO_VERSIONS.metroCache) {
  throw new Error(`metro.config.js: metro ${METRO_VERSIONS.metro} but metro-cache ${METRO_VERSIONS.metroCache}`);
}
const { FileStore } = require(METRO_CACHE_DIR);
for (const dir of ['transform', 'file-map']) fs.mkdirSync(path.join(HARNESS_ROOT, '.metro-cache', dir), { recursive: true });
config.cacheStores = [new FileStore({ root: path.join(HARNESS_ROOT, '.metro-cache', 'transform') })];
config.fileMapCacheDirectory = path.join(HARNESS_ROOT, '.metro-cache', 'file-map');
config.server = { ...config.server, port: 8090 };

module.exports = config;
module.exports.__harness = { HARNESS_ROOT, WORKTREE_ROOT, BASE_CHECKOUT, BLOCKED, directoryPattern, METRO_DIR, METRO_VERSIONS };
