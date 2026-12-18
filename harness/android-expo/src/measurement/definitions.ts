// Generated UI definitions for the scaling workload (W3) and the slider screen.
import type { ComponentNodeSpec, PostCogUiDefinition } from '@postcog/schemas';

const SCHEMA_VERSION = '1.1.0';

/** A single-screen definition with exactly `nodeCount` component nodes (sections of 1 + 9 inputs). */
export function generateDefinition(nodeCount: number): PostCogUiDefinition {
  const children: ComponentNodeSpec[] = [];
  let remaining = nodeCount;
  let group = 0;
  while (remaining > 0) {
    const inputs = Math.min(9, remaining - 1);
    const sectionChildren: ComponentNodeSpec[] = [];
    for (let i = 0; i < inputs; i += 1) {
      sectionChildren.push({
        id: `g${group}.f${i}`,
        type: i % 3 === 2 ? 'numeric-input' : 'text-input',
        field: { stateKey: `g${group}_f${i}` },
        props: { label: `Field ${group}.${i}` },
      });
    }
    children.push({ id: `g${group}`, type: 'section', props: { label: `Group ${group}` }, children: sectionChildren });
    remaining -= inputs + 1;
    group += 1;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    id: `harness.scaling.${nodeCount}`,
    kind: 'module',
    moduleId: 'harness.scaling',
    title: `Scaling ${nodeCount}`,
    version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [{ id: 's.main', route: '/main', title: `Scaling ${nodeCount}`, children }],
  } as PostCogUiDefinition;
}

export function sliderDefinition(): PostCogUiDefinition {
  const slider = (id: string, label: string, field: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ({ id, type: 'slider', props: { label }, field: { stateKey: id.replace(/\W/g, '_'), ...field }, ...extra }) as ComponentNodeSpec;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: 'harness.slider',
    kind: 'module',
    moduleId: 'harness.slider',
    title: 'Slider',
    version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [
      {
        id: 's.main',
        route: '/main',
        title: 'Slider gestures',
        children: [
          slider('sl.step1', 'Step 1 (0–100)', { min: 0, max: 100, step: 1 }),
          slider('sl.step05', 'Step 0.5 (0–10)', { min: 0, max: 10, step: 0.5 }),
          slider('sl.step5', 'Step 5 (0–100)', { min: 0, max: 100, step: 5 }),
          slider('sl.neg', 'Negative (−1 to 1, step 0.25)', { min: -1, max: 1, step: 0.25 }),
          slider('sl.readonly', 'Read-only', { min: 0, max: 100, step: 1, readOnly: true }),
          slider('sl.disabled', 'Disabled when locked', { min: 0, max: 100, step: 1 }, { enabledWhen: { kind: 'falsy', stateKey: 'lock' } }),
          { id: 'sl.lock', type: 'toggle', props: { label: 'Lock the last slider' }, field: { stateKey: 'lock' } } as ComponentNodeSpec,
        ],
      },
    ],
  } as PostCogUiDefinition;
}

/** A definition from a newer minor version with a component type this engine does not know. */
export function newerMinorDefinition(): string {
  return JSON.stringify({
    schemaVersion: '1.9.0',
    id: 'harness.newer',
    kind: 'module',
    moduleId: 'harness.newer',
    title: 'Newer minor',
    version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [
      {
        id: 's.main',
        route: '/main',
        title: 'Newer minor definition',
        children: [
          { id: 'n.known', type: 'text-input', props: { label: 'Known field' }, field: { stateKey: 'known' } },
          { id: 'n.future', type: 'future-gauge', required: true, props: { label: 'Future control' } },
        ],
      },
    ],
  });
}
