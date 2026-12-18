import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import {
  createStandaloneHostContext,
  resolvePresentationTree,
  resolveTheme,
  validateUiDefinition,
} from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import {
  ComponentNodeSpec,
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PTE_SCHEMA_VERSION,
} from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..');
const musicUi = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'templates/music-studio.ui.json'), 'utf8')
) as PostCogUiDefinition;
const lightTheme = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'themes/postcog-default-light.theme.json'), 'utf8')
) as PostCogThemeDefinition;
const oceanTheme = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'themes/postcog-ocean-studio.theme.json'), 'utf8')
) as PostCogThemeDefinition;

function summarizeSamples(samplesMs: number[]): { medianMs: number; p95Ms: number; minMs: number } {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)];
  const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return {
    medianMs: Number(medianMs.toFixed(3)),
    p95Ms: Number(p95Ms.toFixed(3)),
    minMs: Number(sorted[0].toFixed(3)),
  };
}

function buildHundredNodeUi(): PostCogUiDefinition {
  const children: ComponentNodeSpec[] = [];
  for (let i = 0; i < 100; i += 1) {
    children.push({
      id: `bench.node.${i}`,
      type: i % 2 === 0 ? 'text-input' : 'text',
      field: i % 2 === 0 ? { stateKey: `field_${i}` } : undefined,
      props: { label: `Field ${i}`, text: `Item ${i}` },
    });
  }
  return {
    schemaVersion: PTE_SCHEMA_VERSION,
    id: 'bench.100-nodes',
    kind: 'module',
    title: 'Benchmark 100 Nodes',
    version: '1.0.0',
    screens: [{ id: 's.bench', route: '/bench', title: 'Bench', children }],
  };
}

describe('Performance Measurements (Measured Results)', () => {
  it('measures validation, theme resolution, 100-node tree resolution, and RN render latency', () => {
    const hostContext = createStandaloneHostContext({
      profileId: 'bench',
      appearance: 'light',
      capabilities: { 'audio.referenceInput': { supported: true, authorized: true } },
    });

    // 1. Schema validation (50 iterations)
    const valSamples: number[] = [];
    for (let i = 0; i < 50; i += 1) {
      const t0 = performance.now();
      const res = validateUiDefinition(musicUi);
      valSamples.push(performance.now() - t0);
      expect(res.valid).toBe(true);
    }

    // 2. Layered theme resolution (200 iterations)
    const themeSamples: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const t0 = performance.now();
      resolveTheme({
        hostContext,
        applicationTheme: lightTheme,
        hostTheme: oceanTheme,
      });
      themeSamples.push(performance.now() - t0);
    }

    // 3. 100-component tree resolution (200 iterations)
    const hundredUi = buildHundredNodeUi();
    const treeSamples: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const t0 = performance.now();
      resolvePresentationTree({ ui: hundredUi, hostContext, state: {} });
      treeSamples.push(performance.now() - t0);
    }

    // 4. React Native PteRenderer initial mount & theme update (20 iterations)
    const mountSamples: number[] = [];
    const updateSamples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      let renderer!: TestRenderer.ReactTestRenderer;
      const t0 = performance.now();
      act(() => {
        renderer = TestRenderer.create(
          React.createElement(PteRenderer, {
            ui: musicUi,
            hostContext,
            applicationTheme: lightTheme,
            state: { musicalStyle: 'Synthwave' },
            onStateChange: () => {},
            onDispatchAction: () => {},
          })
        );
      });
      mountSamples.push(performance.now() - t0);

      const darkCtx = createStandaloneHostContext({ profileId: 'bench', appearance: 'dark' });
      const t1 = performance.now();
      act(() => {
        renderer.update(
          React.createElement(PteRenderer, {
            ui: musicUi,
            hostContext: darkCtx,
            applicationTheme: oceanTheme,
            state: { musicalStyle: 'Synthwave' },
            onStateChange: () => {},
            onDispatchAction: () => {},
          })
        );
      });
      updateSamples.push(performance.now() - t1);
      act(() => renderer.unmount());
    }

    const report = {
      environment: `${process.version} on ${process.platform}/${process.arch}`,
      validateMusicUi_50x: summarizeSamples(valSamples),
      resolveTheme_200x: summarizeSamples(themeSamples),
      resolve100NodeTree_200x: summarizeSamples(treeSamples),
      rnMountMusicStudio_20x: summarizeSamples(mountSamples),
      rnThemeSwitch_20x: summarizeSamples(updateSamples),
    };

    // Emit structured benchmark summary so it can be recorded verbatim in AGENT_HANDOFF.md
    console.info('[PTE_BENCHMARK]', JSON.stringify(report));

    expect(report.validateMusicUi_50x.medianMs).toBeLessThan(50);
    expect(report.resolveTheme_200x.medianMs).toBeLessThan(10);
    expect(report.resolve100NodeTree_200x.medianMs).toBeLessThan(15);
    expect(report.rnMountMusicStudio_20x.medianMs).toBeLessThan(100);
  });
});
