// Independent audit: package boundaries (Phase B), consumption (Phase C-A) and resource use (Phase J).
// Performance numbers are desktop Node measurements only; never extrapolate them to Android/Hermes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  inspectUntrustedInput,
  PteConfigurationStore,
  resolvePresentationTree,
  validateUiDefinition,
} from '@postcog/core';
import { ComponentNodeSpec } from '@postcog/schemas';
import { standalone, uiWith } from './helpers';

const repoRoot = path.resolve(__dirname, '..', '..');
const packages = ['schemas', 'core', 'components-react-native', 'renderer-react-native'];

function readPkg(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', name, 'package.json'), 'utf8'));
}

describe('AUD-PKG-01 the "react-native" entry point is shipped in the package', () => {
  for (const name of packages) {
    it(`@postcog/${name}: "react-native" field target is covered by "files"`, () => {
      const pkg = readPkg(name);
      const target = String(pkg['react-native'] ?? '');
      const files = (pkg.files as string[]) ?? [];
      const covered = !target || files.some((f) => target.replace(/^\.\//, '').startsWith(f));
      // Observed: "react-native": "./src/index.ts" while files = ["dist"]. A packed tarball
      // would point Metro at a file that is not published.
      expect(covered).toBe(true);
    });
  }
});

describe('AUD-PKG-02 positive: built core is usable without React or React Native', () => {
  it('loads packages/core/dist from Node without pulling react or react-native', () => {
    const distEntry = path.join(repoRoot, 'packages/core/dist/index.js');
    expect(fs.existsSync(distEntry)).toBe(true); // requires `npm run build`
    const req = createRequire(distEntry);
    const core = req(distEntry) as Record<string, unknown>;
    expect(typeof core.resolveTheme).toBe('function');
    const loaded = Object.keys(req.cache);
    expect(loaded.some((p) => /[\\/]node_modules[\\/]react(-native)?[\\/]/.test(p))).toBe(false);
  });

  it('core and schemas declare no React/React Native dependency or peer dependency', () => {
    for (const name of ['schemas', 'core']) {
      const pkg = readPkg(name);
      const deps = JSON.stringify({ ...(pkg.dependencies as object), ...(pkg.peerDependencies as object) });
      expect(deps).not.toMatch(/"react(-native)?"/);
    }
  });
});

function bigUi(count: number): ReturnType<typeof uiWith> {
  const sections: ComponentNodeSpec[] = [];
  for (let s = 0; s < count / 10; s += 1) {
    const children: ComponentNodeSpec[] = [];
    for (let i = 0; i < 9; i += 1) {
      children.push({
        id: `n.${s}.${i}`,
        type: i % 3 === 0 ? 'text-input' : i % 3 === 1 ? 'slider' : 'text',
        field: i % 3 === 2 ? undefined : { stateKey: `k_${s}_${i}`, min: 0, max: 10 },
        visibility: { kind: 'or', conditions: [{ kind: 'truthy', stateKey: 'adv' }, { kind: 'equals', stateKey: 'model', value: 'm1' }] },
        props: { label: `Field ${s}.${i}`, text: 'x' },
      });
    }
    sections.push({ id: `sec.${s}`, type: 'collapsible-panel', children });
  }
  return uiWith(sections);
}

function stats(samples: number[]): { first: number; median: number; p95: number } {
  const sorted = [...samples].slice(1).sort((a, b) => a - b);
  return {
    first: Number(samples[0].toFixed(3)),
    median: Number(sorted[Math.floor(sorted.length / 2)].toFixed(3)),
    p95: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(3)),
  };
}

describe('AUD-PRF-01 characterization: large-template cost and cache growth (desktop Node only)', () => {
  it('measures 500-node validation/resolution, 500 KB string inspection and repeated imports', () => {
    const ui = bigUi(500);
    const raw = JSON.stringify(ui);
    const val: number[] = [];
    const res: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      let t = performance.now();
      expect(validateUiDefinition(raw).valid).toBe(true);
      val.push(performance.now() - t);
      t = performance.now();
      resolvePresentationTree({ ui, hostContext: standalone(), state: { adv: i % 2 === 0, model: 'm1' } });
      res.push(performance.now() - t);
    }
    const padded = JSON.stringify({ schemaVersion: '1.0.0', blob: 'y'.repeat(500 * 1024) });
    const ins: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const t = performance.now();
      inspectUntrustedInput(padded);
      ins.push(performance.now() - t);
    }
    const store = new PteConfigurationStore();
    for (let i = 0; i < 200; i += 1) {
      store.importThemeJson({ schemaVersion: '1.0.0', id: `imported.${i}`, name: `T${i}`, version: '1.0.0', appearances: {} });
    }
    const catalogSize = Object.keys(store.getThemeCatalogRecord()).length;
    const report = {
      environment: `${process.version} ${process.platform}/${process.arch}`,
      uiBytes: raw.length,
      validate500NodesFromString_30x: stats(val),
      resolve500NodeTree_30x: stats(res),
      inspect500KiBString_10x: stats(ins),
      themeCatalogAfter200DistinctImports: catalogSize,
    };
    console.log('[PTE_AUDIT_BENCHMARK]', JSON.stringify(report));
    // SUPERSEDED (Stage 2, PTE-AUD-031). Original audit characterization, kept for history:
    //   "Unbounded catalog growth: each distinct imported theme id is retained forever."
    //   expect(catalogSize).toBe(201);
    // Replacement expectation: imported themes are bounded (default 32) next to the built-in default.
    expect(catalogSize).toBe(1 + 32);
  });
});
