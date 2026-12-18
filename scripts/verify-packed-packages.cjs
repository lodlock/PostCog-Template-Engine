'use strict';
// Packs every publishable @postcog package with `npm pack`, installs the tarballs into an
// isolated consumer under the git-ignored .pack/ folder, and verifies:
//   1. tarball contents (no sources, every exports target present);
//   2. runtime consumption from dist in plain Node (core without React; renderer on React);
//   3. type consumption of the packed declaration files (Node16 and Bundler resolution).
// Nothing is published and nothing is deleted: each run uses a new .pack/run-<timestamp>
// folder (clear .pack/ manually when no longer needed). Run `npm run build` first.
// Uses the caller's npm configuration (set npm_config_cache to keep the cache repo-local).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '..');
const runRoot = path.join(repo, '.pack', `run-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const tarballDir = path.join(runRoot, 'tarballs');
const consumer = path.join(runRoot, 'consumer');
const assets = path.join(__dirname, 'packed-consumer');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const PACKAGES = ['schemas', 'core', 'persistence', 'components-react-native', 'renderer-react-native'];

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    // npm is a .cmd shim on Windows and needs a shell; node and tsc run directly.
    shell: process.platform === 'win32' && cmd === npmCmd,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

function fail(message) {
  console.error(`[PTE_PACKED] FAIL: ${message}`);
  process.exit(1);
}

for (const name of PACKAGES) {
  if (!fs.existsSync(path.join(repo, 'packages', name, 'dist', 'index.js'))) {
    fail(`packages/${name}/dist missing; run npm run build first`);
  }
}

fs.mkdirSync(tarballDir, { recursive: true });
fs.mkdirSync(consumer, { recursive: true });

const summary = { runDir: path.relative(repo, runRoot).split(path.sep).join('/'), packages: {} };
const tarballs = {};
for (const name of PACKAGES) {
  const pkgDir = path.join(repo, 'packages', name);
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const out = run(npmCmd, ['pack', '--json', '--pack-destination', tarballDir], pkgDir);
  const info = JSON.parse(out.slice(out.indexOf('[')))[0];
  const files = info.files.map((f) => f.path);
  if (files.some((f) => f.startsWith('src/'))) {
    fail(`${pkgJson.name} tarball contains src/`);
  }
  if (pkgJson['react-native'] && !files.includes(String(pkgJson['react-native']).replace(/^\.\//, ''))) {
    fail(`${pkgJson.name} "react-native" field points to an unpublished file`);
  }
  const targets = [];
  const collect = (value) => {
    if (typeof value === 'string') targets.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(pkgJson.exports);
  for (const target of targets) {
    const rel = target.replace(/^\.\//, '');
    if (target.includes('*')) {
      const prefix = rel.split('*')[0];
      if (!files.some((f) => f.startsWith(prefix))) fail(`${pkgJson.name} exports pattern ${target} matches nothing`);
    } else if (rel !== 'package.json' && !files.includes(rel)) {
      fail(`${pkgJson.name} exports target ${target} is not in the tarball`);
    }
  }
  tarballs[pkgJson.name] = info.filename;
  summary.packages[pkgJson.name] = {
    tarball: info.filename,
    files: files.length,
    size: info.size,
    unpackedSize: info.unpackedSize,
  };
}

// React Native stand-in for plain Node.
fs.cpSync(path.join(assets, 'react-native-shim'), path.join(runRoot, 'react-native-shim'), { recursive: true });

const rootPkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
const deps = {};
const overrides = {};
for (const [name, file] of Object.entries(tarballs)) {
  deps[name] = `file:../tarballs/${file}`;
  // Force inter-package dependencies onto the local tarballs; never fetch @postcog/* from a registry.
  overrides[name] = `$${name}`;
}
deps.react = rootPkg.devDependencies.react;
deps['react-test-renderer'] = rootPkg.devDependencies['react-test-renderer'];
deps['react-native'] = 'file:../react-native-shim';
deps['@types/react'] = rootPkg.devDependencies['@types/react'];
fs.writeFileSync(
  path.join(consumer, 'package.json'),
  JSON.stringify({ name: 'pte-packed-consumer', private: true, dependencies: deps, overrides }, null, 2)
);
run(npmCmd, ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--legacy-peer-deps', '--no-package-lock'], consumer);

for (const file of ['smoke.cjs', 'template.ui.json', 'consumer-types.tsx']) {
  fs.copyFileSync(path.join(assets, file), path.join(consumer, file));
}

const smoke = run(process.execPath, ['smoke.cjs'], consumer);
process.stdout.write(smoke);
const smokeLine = smoke.split('\n').find((l) => l.startsWith('[PTE_PACKED_SMOKE]'));
if (!smokeLine) fail('runtime smoke produced no result');
summary.runtime = JSON.parse(smokeLine.replace('[PTE_PACKED_SMOKE] ', ''));

// Type consumption: real React Native types from the workspace, PTE types from the tarballs.
const rnTypes = path.relative(consumer, path.join(repo, 'node_modules', 'react-native')).split(path.sep).join('/');
const tsc = path.join(repo, 'node_modules', 'typescript', 'bin', 'tsc');
summary.types = {};
for (const resolution of ['Node16', 'Bundler']) {
  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      module: resolution === 'Node16' ? 'Node16' : 'ESNext',
      moduleResolution: resolution,
      jsx: 'react-jsx',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      esModuleInterop: true,
      types: [],
      paths: { 'react-native': [rnTypes] },
    },
    files: ['consumer-types.tsx'],
  };
  const file = `tsconfig.${resolution.toLowerCase()}.json`;
  fs.writeFileSync(path.join(consumer, file), JSON.stringify(tsconfig, null, 2));
  try {
    run(process.execPath, [tsc, '-p', file], consumer);
    summary.types[resolution] = 'ok';
  } catch (error) {
    process.stdout.write(String(error.stdout ?? ''));
    fail(`type consumption failed with ${resolution} resolution`);
  }
}

console.log('[PTE_PACKED_SUMMARY]', JSON.stringify(summary));
