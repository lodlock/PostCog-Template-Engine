'use strict';
// Installs React 18.3.1 + react-test-renderer 18.3.1 into the git-ignored .compat/react18
// folder so the renderer suites can be re-run against the lower end of the peer range.
// Uses the caller's npm configuration (set npm_config_cache to keep the cache repo-local).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(__dirname, '..', '.compat', 'react18');
const marker = path.join(target, 'node_modules', 'react-test-renderer', 'package.json');
if (fs.existsSync(marker)) {
  process.stdout.write('React 18 compatibility dependencies already installed.\n');
  process.exit(0);
}
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ private: true, name: 'pte-react18-compat' }, null, 2));
execFileSync(
  process.platform === 'win32' ? 'npm.cmd' : 'npm',
  ['install', '--no-audit', '--no-fund', '--no-package-lock', 'react@18.3.1', 'react-test-renderer@18.3.1'],
  { cwd: target, stdio: 'inherit', shell: process.platform === 'win32' }
);
