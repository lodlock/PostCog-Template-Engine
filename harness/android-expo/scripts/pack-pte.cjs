#!/usr/bin/env node
// Packs the five PTE workspaces into harness/android-expo/vendor/pte and points the harness
// package.json at them (Stage 3A, proposal §3A.5).
//
// - Each tarball is named after its content hash (postcog-<name>-<version>-<sha256:12>.tgz), so a
//   changed package always gets a new file path and npm cannot keep a stale copy installed
//   under an unchanged path. Unchanged packages keep their file and hash.
// - manifest.json records the source commit, whether packages/ was clean, versions, SHA-256,
//   npm's sha512 integrity, sizes and entry counts.
// - Run `npm install --workspaces=false` afterwards so the lockfile integrity follows the new
//   archives, then `node scripts/verify-packed-install.cjs`.
//
// Runs the repository build (`npm run build`) first, so a dist/ older than the committed
// sources can never be packed (Stage 3A found exactly that: an archive whose
// dist/slider-gesture.js predated the last source change). --no-build skips it.
// Refuses a dirty packages/ tree unless --allow-dirty is given (the manifest then records
// sourceTreeClean: false).
'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const HARNESS = path.resolve(__dirname, '..');
const REPO = path.resolve(HARNESS, '..', '..');
const VENDOR = path.join(HARNESS, 'vendor', 'pte');
const STAGING = path.join(HARNESS, '.tmp', 'pack-staging');
const PACKAGES = [
  ['@postcog/schemas', 'packages/schemas'],
  ['@postcog/core', 'packages/core'],
  ['@postcog/persistence', 'packages/persistence'],
  ['@postcog/components-react-native', 'packages/components-react-native'],
  ['@postcog/renderer-react-native', 'packages/renderer-react-native'],
];
const allowDirty = process.argv.includes('--allow-dirty');
const skipBuild = process.argv.includes('--no-build');

const git = (...args) => execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();
const npmCli = process.env.npm_execpath && process.env.npm_execpath.endsWith('.js') ? process.env.npm_execpath : null;
function npm(args) {
  const opts = { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] };
  return npmCli
    ? execFileSync(process.execPath, [npmCli, ...args], opts)
    : execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { ...opts, shell: process.platform === 'win32' });
}
const sha = (algo, file, enc = 'hex') => crypto.createHash(algo).update(fs.readFileSync(file)).digest(enc);

const sourceCommit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain', '--', 'packages');
if (dirty && !allowDirty) {
  console.error(`packages/ has uncommitted changes; commit them or pass --allow-dirty:\n${dirty}`);
  process.exit(1);
}
if (!skipBuild) {
  console.log('building PTE (npm run build) ...');
  const opts = { cwd: REPO, stdio: 'inherit' };
  if (npmCli) execFileSync(process.execPath, [npmCli, 'run', 'build'], opts);
  else execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { ...opts, shell: process.platform === 'win32' });
}
for (const [, dir] of PACKAGES) {
  if (!fs.existsSync(path.join(REPO, dir, 'dist'))) {
    console.error(`${dir}/dist is missing: run "npm run build" at the repository root first.`);
    process.exit(1);
  }
}

fs.mkdirSync(VENDOR, { recursive: true });
fs.mkdirSync(STAGING, { recursive: true });
for (const f of fs.readdirSync(STAGING)) fs.unlinkSync(path.join(STAGING, f));

const entries = [];
for (const [name, dir] of PACKAGES) {
  const out = JSON.parse(npm(['pack', '--workspace', name, '--pack-destination', STAGING, '--json', '--ignore-scripts']));
  const info = out[0];
  const staged = path.join(STAGING, info.filename);
  const sha256 = sha('sha256', staged);
  const integrity = `sha512-${sha('sha512', staged, 'base64')}`;
  if (integrity !== info.integrity) throw new Error(`${name}: npm integrity ${info.integrity} differs from computed ${integrity}`);
  const base = info.filename.replace(/\.tgz$/, '');
  const file = `${base}-${sha256.slice(0, 12)}.tgz`;
  const target = path.join(VENDOR, file);
  if (fs.existsSync(target)) {
    if (sha('sha256', target) !== sha256) throw new Error(`${file} exists with different content`);
    fs.unlinkSync(staged);
  } else {
    fs.renameSync(staged, target);
  }
  // Remove superseded archives of this package (single files only).
  for (const f of fs.readdirSync(VENDOR)) {
    if (f !== file && f.startsWith(`${base}-`) && f.endsWith('.tgz')) fs.unlinkSync(path.join(VENDOR, f));
  }
  entries.push({
    name,
    version: info.version,
    sourceDir: dir,
    file,
    sha256,
    integrity,
    size: info.size,
    unpackedSize: info.unpackedSize,
    entryCount: info.entryCount,
  });
}

const previous = fs.existsSync(path.join(VENDOR, 'manifest.json'))
  ? JSON.parse(fs.readFileSync(path.join(VENDOR, 'manifest.json'), 'utf8'))
  : undefined;
const manifest = {
  format: 'pte.harness-vendor',
  formatVersion: 1,
  sourceCommit,
  sourceTreeClean: dirty === '',
  builtBeforePacking: !skipBuild,
  node: process.version,
  npm: npm(['--version']).trim(),
  packages: entries,
};
fs.writeFileSync(path.join(VENDOR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

const pkgPath = path.join(HARNESS, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
for (const e of entries) pkg.dependencies[e.name] = `file:vendor/pte/${e.file}`;
pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

for (const e of entries) {
  const before = previous?.packages?.find((p) => p.name === e.name);
  const status = !before ? 'new' : before.sha256 === e.sha256 ? 'unchanged' : 'changed';
  console.log(`${status.padEnd(9)} ${e.name}@${e.version} ${e.file} sha256=${e.sha256}`);
}
console.log(`source commit ${sourceCommit}${dirty ? ' (packages/ dirty)' : ''}`);
console.log('Next: npm install --workspaces=false, then node scripts/verify-packed-install.cjs');
