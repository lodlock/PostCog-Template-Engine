#!/usr/bin/env node
// Copies the repository's shipped template and themes into src/fixtures (committed), with a
// manifest of SHA-256 hashes and the source commit, so the harness bundles exactly these files.
'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const HARNESS = path.resolve(__dirname, '..');
const REPO = path.resolve(HARNESS, '..', '..');
const OUT = path.join(HARNESS, 'src', 'fixtures');
const sources = [
  'templates/music-studio.ui.json',
  'templates/music-studio.default-user.json',
  ...fs
    .readdirSync(path.join(REPO, 'themes'))
    .filter((f) => f.endsWith('.theme.json'))
    .sort()
    .map((f) => `themes/${f}`),
];

fs.mkdirSync(OUT, { recursive: true });
const files = [];
for (const rel of sources) {
  const content = fs.readFileSync(path.join(REPO, rel));
  JSON.parse(content.toString('utf8'));
  const name = path.basename(rel);
  fs.writeFileSync(path.join(OUT, name), content);
  files.push({ source: rel, file: name, sha256: crypto.createHash('sha256').update(content).digest('hex') });
}
const sourceCommit = execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ sourceCommit, files }, null, 2) + '\n');
for (const f of files) console.log(`${f.file} ${f.sha256}`);
