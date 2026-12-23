#!/usr/bin/env node
// Bundles the harness JavaScript with the same command the release Gradle build uses
// (`expo export:embed`) and inspects the source map (Stage 3A, proposal §3A.6 / §3B.7). No
// native build, no prebuild, no device. Checks:
// - every bundled module is a harness source or lives in the harness's node_modules;
// - every @postcog module comes from node_modules/@postcog/<pkg>/dist (the packed archives);
// - nothing comes from the repository packages/, examples/, root node_modules, the base checkout
//   or a sibling worktree;
// - exactly one react and one react-native package root is bundled.
// Usage: node scripts/verify-bundle.cjs [--dev]   (run after `. scripts/env.ps1`)
//        node scripts/verify-bundle.cjs --map <file> [--report <name>]  (analyze an existing source
//        map only, e.g. the Gradle release build's; --report writes artifacts/reports/<name>.json)
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HARNESS = path.resolve(__dirname, '..');
const dev = process.argv.includes('--dev');
const variant = dev ? 'dev' : 'release';
const outDir = path.join(HARNESS, '.tmp', `bundle-${variant}`);
const reportDir = path.join(HARNESS, 'artifacts', 'reports');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(reportDir, { recursive: true });
const mapArg = process.argv.indexOf('--map');
const analyzeOnly = mapArg > 0 ? path.resolve(process.argv[mapArg + 1]) : undefined;
const reportArg = process.argv.indexOf('--report');
const reportName = reportArg > 0 ? process.argv[reportArg + 1] : undefined;
if (reportName !== undefined && !/^[a-z0-9-]+$/.test(reportName)) throw new Error('--report takes a plain name');
// Reports are evidence: an existing one is never overwritten. Without --report the name has a time stamp.
const stamp = new Date().toISOString().replace(/[-:.]/g, '');
const reportFile = path.join(reportDir, `${reportName ?? `bundle-${variant}-${stamp}`}.json`);
if (fs.existsSync(reportFile)) throw new Error(`report exists, choose another --report name: ${reportFile}`);
const bundle = path.join(outDir, 'index.android.bundle');
const map = analyzeOnly ?? `${bundle}.map`;
const started = Date.now();
if (!analyzeOnly) {
  for (const f of [bundle, map]) if (fs.existsSync(f)) fs.unlinkSync(f);
  const expoCli = require.resolve('expo/bin/cli', { paths: [HARNESS] });
  execFileSync(
    process.execPath,
    [
      expoCli,
      'export:embed',
      '--platform', 'android',
      '--dev', String(dev),
      '--minify', String(!dev),
      '--entry-file', 'index.ts',
      '--bundle-output', bundle,
      '--sourcemap-output', map,
      '--assets-dest', path.join(outDir, 'res'),
      '--reset-cache',
    ],
    { cwd: HARNESS, stdio: 'inherit', env: { ...process.env, NODE_ENV: dev ? 'development' : 'production' } }
  );
}

// Metro writes an indexed source map (`sections`); its source paths are relative to the
// server root, written with a leading "/" (e.g. "/node_modules/react/index.js"), or are
// virtual modules such as "__prelude__". With EXPO_NO_METRO_WORKSPACE_ROOT=1 the server root
// is the harness. A module outside the server root would appear with ".." segments and
// resolves outside the harness, where the checks below reject it.
const sourceMap = JSON.parse(fs.readFileSync(map, 'utf8'));
const rawSources = sourceMap.sections ? sourceMap.sections.flatMap((s) => s.map?.sources ?? []) : sourceMap.sources ?? [];
const VIRTUAL = Symbol('virtual');
const sources = rawSources.map((s) => {
  if (!/[\\/]/.test(s) || s.includes('\0')) return VIRTUAL;
  if (s.startsWith('file://')) return path.normalize(new URL(s).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  if (/^[A-Za-z]:[\\/]/.test(s)) return path.normalize(s); // absolute Windows path
  return path.normalize(path.join(HARNESS, s.replace(/^[\\/]+/, '')));
});

const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const inside = (p, dir) => norm(p).startsWith(norm(path.join(dir, path.sep)));
const NM = path.join(HARNESS, 'node_modules');
const classes = { harnessSource: 0, harnessDependency: 0, postcog: 0, virtual: 0 };
const problems = [];
const postcogFiles = {};
const reactRoots = new Set();
const reactNativeRoots = new Set();
const packages = new Map();

for (const s of sources) {
  if (s === VIRTUAL) {
    classes.virtual += 1;
    continue;
  }
  if (inside(s, NM)) {
    const rest = path.relative(NM, s).split(path.sep);
    const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
    const root = path.join(NM, ...name.split('/'));
    const nestedIdx = rest.lastIndexOf('node_modules');
    const effective = nestedIdx >= 0 ? (rest[nestedIdx + 1].startsWith('@') ? `${rest[nestedIdx + 1]}/${rest[nestedIdx + 2]}` : rest[nestedIdx + 1]) : name;
    const effectiveRoot = nestedIdx >= 0 ? path.join(NM, ...rest.slice(0, nestedIdx + 1), ...effective.split('/')) : root;
    packages.set(effective, (packages.get(effective) ?? new Set()).add(effectiveRoot));
    if (effective === 'react') reactRoots.add(effectiveRoot);
    if (effective === 'react-native') reactNativeRoots.add(effectiveRoot);
    if (name.startsWith('@postcog/')) {
      classes.postcog += 1;
      postcogFiles[name] = (postcogFiles[name] ?? 0) + 1;
      if (rest[2] !== 'dist') problems.push(`@postcog module outside dist/: ${s}`);
    } else {
      classes.harnessDependency += 1;
    }
    continue;
  }
  if (inside(s, path.join(HARNESS, 'src')) || norm(s) === norm(path.join(HARNESS, 'index.ts'))) {
    classes.harnessSource += 1;
    continue;
  }
  problems.push(`module outside the harness: ${s}`);
}

if (reactRoots.size !== 1) problems.push(`expected one react root, found ${[...reactRoots].join(', ') || 'none'}`);
if (reactNativeRoots.size !== 1) problems.push(`expected one react-native root, found ${[...reactNativeRoots].join(', ') || 'none'}`);
// Metro's hot-reload client (development only) comes in two versions pinned by the lockfile: Expo's and React Native's.
const devOnlyDuplicates = dev ? ['metro-runtime'] : [];
for (const [name, roots] of packages) if (roots.size > 1 && !devOnlyDuplicates.includes(name)) problems.push(`package bundled from ${roots.size} locations: ${name}`);
for (const required of ['@postcog/schemas', '@postcog/core', '@postcog/persistence', '@postcog/components-react-native', '@postcog/renderer-react-native']) {
  if (!postcogFiles[required]) problems.push(`${required} not found in the bundle`);
}

const report = {
  variant,
  durationMs: Date.now() - started,
  bundleBytes: analyzeOnly ? undefined : fs.statSync(bundle).size,
  analyzedMap: analyzeOnly ? path.relative(HARNESS, analyzeOnly) : undefined,
  modules: sources.length,
  sourceMapFormat: sourceMap.sections ? 'indexed' : 'basic',
  classes,
  postcogFiles,
  reactRoot: [...reactRoots].map((r) => path.relative(HARNESS, r)),
  reactNativeRoot: [...reactNativeRoots].map((r) => path.relative(HARNESS, r)),
  distinctPackages: packages.size,
  problems,
};
if (!analyzeOnly || reportName) {
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify(report, null, 2));
if (problems.length) process.exit(1);
console.log(`PTE_BUNDLE_GRAPH ok (${variant})`);
