// Workloads W1 (typing) and W2 (simulated session) plus engine timings and memory
// (plan §7, proposal §3C.5). Works in development and release builds: render counts come from
// a counting registry, not React Profiler (whose callbacks production React does not call).
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { createStandaloneHostContext, resolvePresentationTree, validateUiDefinition } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { musicStudioUi, musicStudioUiJson, shippedThemes } from '../fixtures';
import { createCountingRegistry, hermesStats, nextFrame, report, startFrameMonitor, summarize } from '../measurement/instrumentation';
import { Button, ButtonRow, LogView, styles, useHarnessState, useLog } from '../host/common';

const TYPED = 'Analog dreams in C minor';

export function WorkloadScreen() {
  const { state, setState, onStateChange } = useHarnessState(musicStudioUi);
  const counter = React.useMemo(() => createCountingRegistry(), []);
  const [mounted, setMounted] = React.useState(true);
  const [themeIndex, setThemeIndex] = React.useState(0);
  const [language, setLanguage] = React.useState('en');
  const [busy, setBusy] = React.useState(false);
  const { lines, log } = useLog('workload');
  const committed = React.useRef<(() => void) | null>(null);
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.workload' }), []);

  // Resolves the pending "committed" promise after React commits the next render.
  React.useLayoutEffect(() => {
    committed.current?.();
    committed.current = null;
  });
  const commitOf = (update: () => void) =>
    new Promise<void>((resolve) => {
      committed.current = resolve;
      update();
    });

  const engineTimings = () => {
    const resolveMs: number[] = [];
    const validateMs: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const t = performance.now();
      resolvePresentationTree({ ui: musicStudioUi, hostContext, state });
      resolveMs.push(performance.now() - t);
    }
    for (let i = 0; i < 50; i += 1) {
      const t = performance.now();
      validateUiDefinition(musicStudioUiJson);
      validateMs.push(performance.now() - t);
    }
    const result = { resolve: summarize(resolveMs), validate: summarize(validateMs), hermes: hermesStats() };
    report('engine', result);
    log(`engine resolve median ${result.resolve.median} ms, validate median ${result.validate.median} ms`);
  };

  const typing = async () => {
    setBusy(true);
    setState((p) => ({ ...p, musicalStyle: '' }));
    await nextFrame();
    counter.reset();
    const commitMs: number[] = [];
    for (let i = 1; i <= 20; i += 1) {
      const text = TYPED.slice(0, i);
      const t = performance.now();
      await commitOf(() => onStateChange('musicalStyle', text));
      commitMs.push(performance.now() - t);
      await nextFrame();
    }
    const result = {
      keystrokes: 20,
      componentRenders: counter.total(),
      rendersPerKeystroke: counter.total() / 20,
      distinctNodesRendered: counter.counts.size,
      keystrokeToCommitMs: summarize(commitMs),
      hermes: hermesStats(),
    };
    report('W1-typing', result);
    log(`W1 renders/keystroke ${result.rendersPerKeystroke}, commit median ${result.keystrokeToCommitMs.median} ms`);
    setBusy(false);
  };

  const session = async (durationMs: number) => {
    setBusy(true);
    const heapStart = hermesStats();
    const stop = startFrameMonitor();
    const started = performance.now();
    let cycles = 0;
    while (performance.now() - started < durationMs) {
      for (const ch of 'abc') await commitOf(() => onStateChange('lyrics', `${String(state.lyrics ?? '')}${ch}`));
      await commitOf(() => onStateChange('temperature', Math.round(Math.random() * 100) / 100));
      await commitOf(() => setThemeIndex((i) => i + 1));
      await commitOf(() => setLanguage((l) => (l === 'en' ? 'it' : 'en')));
      await commitOf(() => setMounted(false));
      await commitOf(() => setMounted(true));
      cycles += 1;
      await nextFrame();
    }
    const frames = stop();
    const result = { durationMs: Math.round(performance.now() - started), cycles, frames, heapStart, heapEnd: hermesStats() };
    report('W2-session', result);
    log(`W2 ${cycles} cycles, ${frames.dropped}/${frames.frames} JS frames dropped`);
    setBusy(false);
  };

  return (
    <View style={styles.fill}>
      <ButtonRow>
        <Button label="Engine timings" disabled={busy} onPress={engineTimings} />
        <Button label="W1 typing" disabled={busy} onPress={typing} />
        <Button label="W2 30 s" disabled={busy} onPress={() => session(30_000)} />
        <Button label="W2 5 min" disabled={busy} onPress={() => session(300_000)} />
        <Button label="Hermes stats" onPress={() => { const h = hermesStats(); report('hermes', { ...h }); log(JSON.stringify(h)); }} />
      </ButtonRow>
      <View style={styles.fill}>
        {mounted ? (
          <PteRenderer
            ui={musicStudioUi}
            hostContext={hostContext}
            applicationTheme={shippedThemes[themeIndex % shippedThemes.length]}
            localization={{ language }}
            componentRegistry={counter.registry}
            state={state}
            onStateChange={onStateChange}
            onDispatchAction={() => {}}
          />
        ) : (
          <Text style={styles.note}>Unmounted</Text>
        )}
      </View>
      <ScrollView style={{ maxHeight: 180 }}>
        <LogView lines={lines} testID="workload-log" />
      </ScrollView>
    </View>
  );
}
