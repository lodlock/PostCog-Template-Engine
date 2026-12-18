// Measurement helpers that work in development AND release builds (Stage 3A).
//
// React Profiler `onRender` callbacks are not called by React's production renderer, so render
// counts come from a counting component registry instead (wrapping every registered component).
// Hermes statistics come from HermesInternal when the engine exposes it; availability is
// reported rather than assumed. Results are logged as one JSON line per measurement:
//   PTE_STAGE3_MEASUREMENT {...}
// and collected from logcat in Stage 3C (`adb logcat -d --pid=<pid>`).
import React from 'react';
import { createDefaultComponentRegistry, type ComponentRegistry, type PteComponentProps } from '@postcog/components-react-native';

export function report(kind: string, data: Record<string, unknown>): void {
  // eslint-disable-next-line no-console
  console.log(`PTE_STAGE3_MEASUREMENT ${JSON.stringify({ kind, at: Date.now(), ...data })}`);
}

export interface RenderCounter {
  registry: ComponentRegistry;
  counts: Map<string, number>;
  total(): number;
  reset(): void;
}

/** A registry whose components count their renders per node id. */
export function createCountingRegistry(base: ComponentRegistry = createDefaultComponentRegistry()): RenderCounter {
  const registry = base.clone();
  const counts = new Map<string, number>();
  for (const type of registry.listTypes()) {
    const Inner = registry.get(type);
    if (!Inner) continue;
    const Counted = (props: PteComponentProps) => {
      counts.set(props.node.spec.id, (counts.get(props.node.spec.id) ?? 0) + 1);
      return React.createElement(Inner, props);
    };
    registry.register(type, Counted, { allowBuiltInOverride: true });
  }
  return {
    registry,
    counts,
    total: () => [...counts.values()].reduce((a, b) => a + b, 0),
    reset: () => counts.clear(),
  };
}

export interface HermesStatsResult {
  available: boolean;
  engine: 'hermes' | 'other';
  stats?: Record<string, number>;
}

export function hermesStats(): HermesStatsResult {
  const hermes = (globalThis as { HermesInternal?: { getInstrumentedStats?: () => Record<string, number> } }).HermesInternal;
  if (!hermes) return { available: false, engine: 'other' };
  if (typeof hermes.getInstrumentedStats !== 'function') return { available: false, engine: 'hermes' };
  try {
    return { available: true, engine: 'hermes', stats: hermes.getInstrumentedStats() };
  } catch {
    return { available: false, engine: 'hermes' };
  }
}

export function summarize(values: number[]): { n: number; median: number; p95: number; max: number } {
  if (values.length === 0) return { n: 0, median: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { n: sorted.length, median: round(at(0.5)), p95: round(at(0.95)), max: round(sorted[sorted.length - 1]) };
}

/** JS-thread frame monitor: requestAnimationFrame deltas; a delta over 1.5 frames counts as dropped. */
export function startFrameMonitor(frameMs = 1000 / 60): () => { frames: number; dropped: number; deltas: ReturnType<typeof summarize> } {
  const deltas: number[] = [];
  let last = performance.now();
  let handle = 0;
  let running = true;
  const tick = (now: number) => {
    deltas.push(now - last);
    last = now;
    if (running) handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);
  return () => {
    running = false;
    cancelAnimationFrame(handle);
    return { frames: deltas.length, dropped: deltas.filter((d) => d > frameMs * 1.5).length, deltas: summarize(deltas) };
  };
}

export const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
