// Workload W3: structural sharing at 100, 250 and 500 nodes (plan §7.2, proposal §3C.5).
import React from 'react';
import { ScrollView, Text } from 'react-native';
import { createStandaloneHostContext, resolvePresentationTree, type ResolvedNode, type ResolvedPresentationTree } from '@postcog/core';
import { generateDefinition } from '../measurement/definitions';
import { report, summarize } from '../measurement/instrumentation';
import { Button, ButtonRow, LogView, styles, useLog } from '../host/common';

function countNodes(tree: ResolvedPresentationTree, previous: ResolvedPresentationTree | undefined) {
  const before = new Set<ResolvedNode>();
  const collect = (nodes: ResolvedNode[], into: Set<ResolvedNode>) => nodes.forEach((n) => { into.add(n); collect(n.children, into); });
  if (previous) previous.screens.forEach((s) => collect(s.children, before));
  let total = 0;
  let shared = 0;
  const walk = (nodes: ResolvedNode[]) =>
    nodes.forEach((n) => {
      total += 1;
      if (before.has(n)) shared += 1;
      walk(n.children);
    });
  tree.screens.forEach((s) => walk(s.children));
  return { total, shared, changed: total - shared };
}

export function ScalingScreen() {
  const { lines, log } = useLog('scaling');
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.scaling' }), []);

  const measure = (nodeCount: number) => {
    const ui = generateDefinition(nodeCount);
    let state: Record<string, string> = {};
    let previous = resolvePresentationTree({ ui, hostContext, state });
    const withSharing: number[] = [];
    const without: number[] = [];
    let sharing = { total: 0, shared: 0, changed: 0 };
    for (let i = 0; i < 50; i += 1) {
      state = { ...state, g0_f0: `value ${i}` };
      let t = performance.now();
      const next = resolvePresentationTree({ ui, hostContext, state, previousTree: previous });
      withSharing.push(performance.now() - t);
      t = performance.now();
      resolvePresentationTree({ ui, hostContext, state });
      without.push(performance.now() - t);
      sharing = countNodes(next, previous);
      previous = next;
    }
    const result = { nodeCount, resolveWithPreviousTreeMs: summarize(withSharing), resolveWithoutMs: summarize(without), lastEdit: sharing };
    report('W3-scaling', result);
    log(`${nodeCount} nodes: shared ${sharing.shared}/${sharing.total}; median ${result.resolveWithPreviousTreeMs.median} ms vs ${result.resolveWithoutMs.median} ms`);
  };

  return (
    <ScrollView>
      <Text style={styles.note}>Edits one field 50 times and resolves with and without the previous tree.</Text>
      <ButtonRow>
        {[100, 250, 500].map((n) => (
          <Button key={n} label={`${n} nodes`} onPress={() => measure(n)} />
        ))}
      </ButtonRow>
      <LogView lines={lines} testID="scaling-log" />
    </ScrollView>
  );
}
