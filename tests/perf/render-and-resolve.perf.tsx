// Reproducible before/after measurement for Stage 2 (PTE-AUD-009 and resolver cost).
// Uses only public APIs so the identical file runs against the pre-remediation baseline.
// Desktop Node + react-test-renderer + RN shim only: NOT evidence of Android/Hermes behaviour.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import {
  createStandaloneHostContext,
  resolvePresentationTree,
  validateUiDefinition,
} from '@postcog/core';
import {
  createDefaultComponentRegistry,
  PteComponent,
  PteComponentProps,
} from '@postcog/components-react-native';
import { PteRenderer } from '@postcog/renderer-react-native';
import { JsonPrimitive, PostCogUiDefinition } from '@postcog/schemas';

const repoRoot = path.resolve(__dirname, '..', '..');
const musicUi = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'templates/music-studio.ui.json'), 'utf8')
) as PostCogUiDefinition;

type State = Record<string, JsonPrimitive | JsonPrimitive[]>;

function countingRegistry(counts: Map<string, number>) {
  const base = createDefaultComponentRegistry();
  const wrapped = createDefaultComponentRegistry();
  for (const type of base.listTypes()) {
    const Inner = base.get(type) as PteComponent;
    const Counted: React.FC<PteComponentProps> = (props) => {
      counts.set(props.node.spec.id, (counts.get(props.node.spec.id) ?? 0) + 1);
      return <Inner {...props} />;
    };
    wrapped.register(type, Counted, { allowBuiltInOverride: true });
  }
  return wrapped;
}

function findFirstTextInputStateKey(ui: PostCogUiDefinition): { nodeId: string; stateKey: string } {
  const visit = (nodes: PostCogUiDefinition['screens'][number]['children']): { nodeId: string; stateKey: string } | undefined => {
    for (const n of nodes) {
      if ((n.type === 'text-input' || n.type === 'multiline-input') && n.field) {
        return { nodeId: n.id, stateKey: n.field.stateKey };
      }
      const found = visit(n.children ?? []);
      if (found) return found;
    }
    return undefined;
  };
  for (const screen of ui.screens) {
    const found = visit(screen.children);
    if (found) return found;
  }
  throw new Error('no text input');
}

describe('Stage 2 measurements (before/after)', () => {
  it('counts component renders per keystroke and times resolution', () => {
    const counts = new Map<string, number>();
    const registry = countingRegistry(counts);
    const target = findFirstTextInputStateKey(musicUi);
    const hostContext = createStandaloneHostContext({
      profileId: 'default',
      capabilities: { 'audio.referenceInput': { supported: true, authorized: true } },
    });

    function Harness() {
      const [state, setState] = useState<State>({});
      return (
        <PteRenderer
          ui={musicUi}
          hostContext={hostContext}
          state={state}
          componentRegistry={registry}
          onStateChange={(k, v) => setState((prev) => ({ ...prev, [k]: v }))}
          onDispatchAction={() => {}}
        />
      );
    }

    let r!: TestRenderer.ReactTestRenderer;
    act(() => {
      r = TestRenderer.create(<Harness />);
    });
    const mountedNodes = counts.size;
    const mountRenders = [...counts.values()].reduce((a, b) => a + b, 0);
    counts.clear();

    const keystrokes = ['a', 'ab', 'abc', 'abcd', 'abcde'];
    for (const text of keystrokes) {
      const input = r.root.findByProps({ testID: `pte-input-${target.nodeId}` });
      act(() => input.props.onChangeText(text));
    }
    const keystrokeRenders = [...counts.values()].reduce((a, b) => a + b, 0);
    const distinctNodesReRendered = counts.size;

    const samples: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const t = performance.now();
      resolvePresentationTree({ ui: musicUi, hostContext, state: { [target.stateKey]: `v${i}` } });
      samples.push(performance.now() - t);
    }
    const vSamples: number[] = [];
    const raw = JSON.stringify(musicUi);
    for (let i = 0; i < 50; i += 1) {
      const t = performance.now();
      validateUiDefinition(raw);
      vSamples.push(performance.now() - t);
    }
    const median = (xs: number[]) => {
      const s = [...xs].slice(1).sort((a, b) => a - b);
      return Number(s[Math.floor(s.length / 2)].toFixed(4));
    };
    const report = {
      environment: `${process.version} ${process.platform}/${process.arch} react ${React.version}`,
      template: 'templates/music-studio.ui.json',
      mountedNodes,
      mountRenders,
      keystrokes: keystrokes.length,
      componentRendersDuringKeystrokes: keystrokeRenders,
      rendersPerKeystroke: Number((keystrokeRenders / keystrokes.length).toFixed(2)),
      distinctNodesReRendered,
      resolveMusicStudioMedianMs_200x: median(samples),
      validateMusicStudioFromStringMedianMs_50x: median(vSamples),
    };
    console.log('[PTE_STAGE2_MEASUREMENT]', JSON.stringify(report));
    expect(mountedNodes).toBeGreaterThan(0);
  });
});
