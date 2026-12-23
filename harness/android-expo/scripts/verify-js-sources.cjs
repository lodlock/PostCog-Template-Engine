#!/usr/bin/env node
// Proves which JavaScript a source map was built from, independently of any APK hash. The debug APK
// contains no JavaScript, so its hash says nothing about the code Metro serves.
//
// For every module in the map, using the source text the map itself carries:
//   - harness modules must equal the file at the given commit (line endings ignored);
//   - @postcog modules must come from dist/ and equal the installed file, which
//     verify-packed-install.cjs ties to the approved archives;
// and every harness source file at that commit that has run-time code must be in the map.
// Usage: node scripts/verify-js-sources.cjs --map <file> --commit <full id> [--report <name>]
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HARNESS = path.resolve(__dirname, '..');
const REPO = path.resolve(HARNESS, '..', '..');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const map = arg('--map');
const commit = arg('--commit');
const reportName = arg('--report');
if (!map || !/^[0-9a-f]{64}$/.test(commit ?? '')) throw new Error('--map <file> and --commit <full id> are required');
if (reportName !== undefined && !/^[a-z0-9-]+$/.test(reportName)) throw new Error('--report takes a plain name');

const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { maxBuffer: 1 << 28 });
const norm = (s) => s.replace(/\r\n/g, '\n');
const raw = JSON.parse(fs.readFileSync(path.resolve(map), 'utf8'));
const parts = raw.sections ? raw.sections.map((s) => s.map) : [raw];
const problems = [];
const seen = { harness: new Set(), postcog: 0, other: 0 };

for (const m of parts) (m.sources ?? []).forEach((s, i) => {
  if (!/[\\/]/.test(s) || s.includes('\0')) return;
  let rel = s.replace(/\\/g, '/');
  const h = HARNESS.replace(/\\/g, '/');
  if (rel.toLowerCase().startsWith(h.toLowerCase())) rel = rel.slice(h.length);
  rel = rel.replace(/^\/+/, '');
  const text = m.sourcesContent?.[i];
  if (rel.startsWith('node_modules/') && !rel.startsWith('node_modules/@postcog/')) { seen.other += 1; return; }
  if (typeof text !== 'string') { problems.push(`no source text in the map: ${rel}`); return; }
  if (rel.startsWith('node_modules/@postcog/')) {
    seen.postcog += 1;
    const f = path.join(HARNESS, rel);
    if (!/^node_modules\/@postcog\/[^/]+\/dist\//.test(rel)) problems.push(`PTE module outside dist/: ${rel}`);
    else if (!fs.existsSync(f) || norm(fs.readFileSync(f, 'utf8')) !== norm(text)) problems.push(`differs from the installed package: ${rel}`);
    return;
  }
  let want;
  try { want = git('show', `${commit}:harness/android-expo/${rel}`).toString('utf8'); } catch { problems.push(`not in commit ${commit.slice(0, 12)}: ${rel}`); return; }
  seen.harness.add(rel);
  if (norm(want) !== norm(text)) problems.push(`differs from commit ${commit.slice(0, 12)}: ${rel}`);
});

const expected = git('ls-tree', '-r', '--name-only', commit, '--', 'harness/android-expo/src', 'harness/android-expo/index.ts')
  .toString('utf8').split('\n').filter((f) => /\.tsx?$/.test(f)).map((f) => f.slice('harness/android-expo/'.length));
const missing = expected.filter((f) => !seen.harness.has(f));
if (missing.length) problems.push(`harness sources missing from the map: ${missing.join(', ')}`);
if (!seen.postcog) problems.push('no @postcog module in the map');

const report = { tool: 'verify-js-sources', map: path.relative(HARNESS, path.resolve(map)), commit, harnessModules: seen.harness.size, postcogModules: seen.postcog, otherModules: seen.other, problems };
if (reportName) fs.writeFileSync(path.join(HARNESS, 'artifacts', 'reports', `${reportName}.json`), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report, null, 2));
if (problems.length) process.exit(1);
console.log('PTE_JS_SOURCES ok');
