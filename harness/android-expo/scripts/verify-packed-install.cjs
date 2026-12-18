#!/usr/bin/env node
// Verifies that the installed @postcog packages are exactly the archives in vendor/pte
// (Stage 3A, proposal §3A.5). For each package in vendor/pte/manifest.json:
//   1. the archive on disk still has the recorded SHA-256 and sha512 integrity;
//   2. package.json depends on file:vendor/pte/<file>;
//   3. package-lock.json resolves to that file with the same integrity;
//   4. node_modules/@postcog/<name> is a real directory (not a link into the repository) whose
//      files are byte-identical to the archive's files, with no file missing or extra.
// The archive is read in memory (gzip + tar); nothing is extracted to disk.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const HARNESS = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(HARNESS, 'vendor/pte/manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(HARNESS, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(HARNESS, 'package-lock.json'), 'utf8'));

const hash = (algo, buf, enc = 'hex') => crypto.createHash(algo).update(buf).digest(enc);

/** Minimal ustar/pax reader: returns Map<path, Buffer> of regular files. */
function readTar(buffer) {
  const files = new Map();
  let offset = 0;
  let paxPath;
  const str = (b, s, l) => b.subarray(s, s + l).toString('utf8').replace(/\0.*$/s, '');
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = str(header, 0, 100);
    const size = parseInt(str(header, 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    const prefix = str(header, 345, 155);
    const body = buffer.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      const m = body.toString('utf8').match(/\d+ path=([^\n]*)\n/);
      paxPath = m ? m[1] : undefined;
      continue;
    }
    if (type === 'g') continue;
    const full = paxPath ?? (prefix ? `${prefix}/${name}` : name);
    paxPath = undefined;
    if (type === '0' || type === '\0' || type === '7') files.set(full, Buffer.from(body));
  }
  return files;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`symbolic link inside installed package: ${full}`);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

const problems = [];
const report = [];
for (const entry of manifest.packages) {
  const archive = path.join(HARNESS, 'vendor/pte', entry.file);
  if (!fs.existsSync(archive)) {
    problems.push(`${entry.name}: archive ${entry.file} missing (run scripts/pack-pte.cjs)`);
    continue;
  }
  const buf = fs.readFileSync(archive);
  const sha256 = hash('sha256', buf);
  const integrity = `sha512-${hash('sha512', buf, 'base64')}`;
  if (sha256 !== entry.sha256) problems.push(`${entry.name}: archive sha256 ${sha256} != manifest ${entry.sha256}`);
  if (integrity !== entry.integrity) problems.push(`${entry.name}: archive integrity differs from manifest`);

  const spec = pkg.dependencies?.[entry.name];
  if (spec !== `file:vendor/pte/${entry.file}`) problems.push(`${entry.name}: package.json has ${spec}`);

  const locked = lock.packages?.[`node_modules/${entry.name}`];
  if (!locked) problems.push(`${entry.name}: not in package-lock.json`);
  else {
    if (locked.resolved !== `file:vendor/pte/${entry.file}`) problems.push(`${entry.name}: lock resolved ${locked.resolved}`);
    if (locked.integrity !== integrity) problems.push(`${entry.name}: lock integrity ${locked.integrity} != archive ${integrity}`);
    if (locked.version !== entry.version) problems.push(`${entry.name}: lock version ${locked.version} != ${entry.version}`);
    if (locked.link) problems.push(`${entry.name}: installed as a link`);
  }

  const installed = path.join(HARNESS, 'node_modules', ...entry.name.split('/'));
  const stat = fs.lstatSync(installed, { throwIfNoEntry: false });
  if (!stat) {
    problems.push(`${entry.name}: not installed`);
    continue;
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    problems.push(`${entry.name}: installed path is not a real directory`);
    continue;
  }
  const tarFiles = readTar(zlib.gunzipSync(buf));
  const expected = new Map([...tarFiles].map(([p, b]) => [p.replace(/^package\//, ''), b]));
  const actual = new Set(listFiles(installed));
  let mismatched = 0;
  for (const [rel, content] of expected) {
    if (!actual.has(rel)) {
      problems.push(`${entry.name}: ${rel} missing from node_modules`);
      continue;
    }
    if (hash('sha256', fs.readFileSync(path.join(installed, rel))) !== hash('sha256', content)) {
      mismatched += 1;
      problems.push(`${entry.name}: ${rel} differs from the archive`);
    }
  }
  for (const rel of actual) {
    if (!expected.has(rel)) problems.push(`${entry.name}: ${rel} installed but not in the archive`);
  }
  const installedVersion = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8')).version;
  report.push({ name: entry.name, version: installedVersion, file: entry.file, sha256: entry.sha256, files: expected.size, mismatched });
}

console.log(JSON.stringify({ sourceCommit: manifest.sourceCommit, sourceTreeClean: manifest.sourceTreeClean, packages: report }, null, 2));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('PTE_PACKED_PROVENANCE ok: installed packages match the vendored archives byte for byte');
