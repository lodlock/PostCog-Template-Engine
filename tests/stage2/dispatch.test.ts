// Stage 2 regression tests: snapshot-based dispatch integrity (PTE-AUD-006, -018, -019, ADR 0008).
import { describe, expect, it, vi } from 'vitest';
import {
  createActionRegistry,
  createDispatchGuard,
  dispatchDeclarativeAction,
  DispatchActionOptions,
  isActionAllowedByHostPolicy,
  redactSensitiveState,
  resolvePresentationTree,
} from '@postcog/core';
import { PostCogUiDefinition } from '@postcog/schemas';
import { hosted, standalone, uiWith } from '../audit/helpers';

const ui: PostCogUiDefinition = uiWith(
  [
    { id: 'n.prompt', type: 'text-input', props: { label: 'Prompt' }, field: { stateKey: 'prompt', required: true } },
    {
      id: 'n.ref',
      type: 'text-input',
      visibility: { kind: 'equals', stateKey: 'model', value: 'a' },
      field: { stateKey: 'ref', required: true },
    },
    { id: 'n.key', type: 'text-input', field: { stateKey: 'apiKey', sensitive: true } },
    { id: 'n.go', type: 'button', props: { label: 'Go' }, action: { actionId: 'studio.generate', validateScreenBeforeDispatch: true, staticParams: { kind: 'song' } } },
    { id: 'n.adv', type: 'button', presentationLevel: 'advanced', props: { label: 'Adv' }, action: { actionId: 'studio.advanced' } },
    {
      id: 'n.del',
      type: 'button',
      props: { label: 'Delete' },
      action: { actionId: 'studio.delete', confirmationRequired: { title: 'Delete?', message: 'This cannot be undone.' } },
    },
    { id: 'n.cap', type: 'button', props: { label: 'Cap' }, action: { actionId: 'studio.cap', requiredCapabilities: ['cap.x'] } },
  ],
  { defaults: { defaultScreenId: 's.main', presentationMode: 'standard' } }
);

function setup(handlers: Record<string, (req: never) => unknown> = {}) {
  const calls: Array<{ actionId: string; state: Record<string, unknown>; staticParams: unknown }> = [];
  const record = (actionId: string) => (req: { state: Record<string, unknown>; staticParams: unknown }) => {
    calls.push({ actionId, state: req.state, staticParams: req.staticParams });
    return 'ok';
  };
  const registry = createActionRegistry({
    'studio.generate': record('studio.generate'),
    'studio.advanced': record('studio.advanced'),
    'studio.delete': record('studio.delete'),
    'studio.cap': record('studio.cap'),
    ...(handlers as Record<string, never>),
  });
  return { registry, calls };
}

function dispatch(
  registry: ReturnType<typeof createActionRegistry>,
  sourceNodeId: string,
  actionId: string,
  state: Record<string, unknown>,
  extra: Partial<DispatchActionOptions> = {}
) {
  const hostContext = extra.hostContext ?? standalone();
  const resolvedTree = extra.resolvedTree ?? resolvePresentationTree({ ui, hostContext, state: state as never });
  return dispatchDeclarativeAction({
    ui,
    hostContext,
    resolvedTree,
    registry,
    binding: { actionId },
    sourceNodeId,
    screenId: 's.main',
    state: state as never,
    ...extra,
  });
}

describe('namespace prefixes respect segment boundaries', () => {
  it.each([
    ['music', 'music', true],
    ['music', 'music.generate', true],
    ['music', 'musicx.delete', false],
    ['music.', 'music.generate', true],
    ['music.', 'music', false],
    ['music.', 'musicx.generate', false],
    ['', 'anything', false],
  ])('prefix %s vs %s -> %s', (prefix, actionId, allowed) => {
    expect(isActionAllowedByHostPolicy(actionId, [prefix])).toBe(allowed);
  });
});

describe('the action must come from an authorized, applicable, enabled control', () => {
  it('dispatches from a visible enabled control with the validated snapshot', async () => {
    const { registry, calls } = setup();
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'hello', model: 'b', ref: 'stale', apiKey: 'k' });
    expect(res.dispatched).toBe(true);
    // Irrelevant value excluded; host state passes through.
    expect(calls[0].state).toEqual({ prompt: 'hello', model: 'b', apiKey: 'k' });
    expect(calls[0].staticParams).toEqual({ kind: 'song' });
  });

  it('refuses an action id that is not the control\'s declared action', async () => {
    const { registry, calls } = setup();
    const res = await dispatch(registry, 'n.go', 'studio.delete', { prompt: 'x' });
    expect(res.dispatched).toBe(false);
    expect(res.diagnostics[0].code).toBe('ACTION_SOURCE_MISMATCH');
    expect(calls).toHaveLength(0);
  });

  it('refuses unknown sources, hidden sources and capability-gated sources', async () => {
    const { registry } = setup();
    expect((await dispatch(registry, 'n.ghost', 'studio.generate', { prompt: 'x' })).diagnostics[0].code).toBe('ACTION_SOURCE_NOT_FOUND');
    expect((await dispatch(registry, 'n.adv', 'studio.advanced', {})).diagnostics[0].code).toBe('ACTION_SOURCE_UNAVAILABLE');
    expect((await dispatch(registry, 'n.cap', 'studio.cap', {})).diagnostics[0].code).toBe('CAPABILITY_MISSING');
  });

  it('refuses unregistered and policy-blocked actions', async () => {
    const registry = createActionRegistry();
    expect((await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' })).diagnostics[0].code).toBe('ACTION_NOT_REGISTERED');
    const { registry: r2 } = setup();
    const blocked = await dispatch(r2, 'n.go', 'studio.generate', { prompt: 'x' }, { hostContext: hosted('profile.a', { allowedActionPrefixes: ['stud'] }) });
    expect(blocked.diagnostics[0].code).toBe('ACTION_BLOCKED_BY_HOST_POLICY');
  });

  it('refuses dispatch from a screen whose required element is unavailable', async () => {
    const blockedUi = uiWith([
      { id: 'n.cam', type: 'studio:camera', required: true, requiredCapabilities: ['cap.camera'] },
      { id: 'n.go', type: 'button', action: { actionId: 'studio.generate' } },
    ]);
    const { registry } = setup();
    const hostContext = standalone();
    const res = await dispatchDeclarativeAction({
      ui: blockedUi, hostContext, registry, binding: { actionId: 'studio.generate' }, sourceNodeId: 'n.go', screenId: 's.main', state: {},
      resolvedTree: resolvePresentationTree({ ui: blockedUi, hostContext, state: {} }),
    });
    expect(res.diagnostics[0].code).toBe('SCREEN_DEGRADED');
  });
});

describe('validation and submission use one snapshot', () => {
  it('validates the current state, not the tree the user saw', async () => {
    const { registry, calls } = setup();
    const staleTree = resolvePresentationTree({ ui, hostContext: standalone(), state: { prompt: '' } });
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'typed' }, { resolvedTree: staleTree });
    expect(res.dispatched).toBe(true);
    expect(calls[0].state.prompt).toBe('typed');
    const empty = await dispatch(registry, 'n.go', 'studio.generate', { prompt: '' }, { resolvedTree: resolvePresentationTree({ ui, hostContext: standalone(), state: { prompt: 'seen' } }) });
    expect(empty.dispatched).toBe(false);
    expect(empty.validationErrors?.[0].stateKey).toBe('prompt');
  });

  it('refuses a tree from another profile or definition, and a profile switch during confirmation', async () => {
    const { registry, calls } = setup();
    const treeA = resolvePresentationTree({ ui, hostContext: standalone('profile.a'), state: { prompt: 'x' } });
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' }, { hostContext: standalone('profile.b'), resolvedTree: treeA });
    expect(res.diagnostics[0].code).toBe('STALE_DISPATCH');

    let current = 'profile.a';
    const switched = await dispatch(registry, 'n.del', 'studio.delete', {}, {
      confirm: async () => { current = 'profile.b'; return true; },
      getCurrentProfileId: () => current,
    });
    expect(switched.diagnostics[0].code).toBe('STALE_DISPATCH');
    expect(calls).toHaveLength(0);
  });
});

describe('confirmation is honoured and fails closed', () => {
  it('fails closed without a confirmation step and returns the prompt details', async () => {
    const { registry, calls } = setup();
    const res = await dispatch(registry, 'n.del', 'studio.delete', {});
    expect(res.dispatched).toBe(false);
    expect(res.diagnostics[0].code).toBe('CONFIRMATION_REQUIRED');
    expect(res.confirmationRequired).toMatchObject({ title: 'Delete?', message: 'This cannot be undone.' });
    expect(calls).toHaveLength(0);
  });

  it('runs only after the user confirms', async () => {
    const { registry, calls } = setup();
    expect((await dispatch(registry, 'n.del', 'studio.delete', {}, { confirm: () => false })).diagnostics[0].code).toBe('ACTION_NOT_CONFIRMED');
    expect((await dispatch(registry, 'n.del', 'studio.delete', {}, { confirm: () => { throw new Error('x'); } })).dispatched).toBe(false);
    expect((await dispatch(registry, 'n.del', 'studio.delete', {}, { confirm: async () => true })).dispatched).toBe(true);
    expect((await dispatch(registry, 'n.del', 'studio.delete', {}, { confirmed: true })).dispatched).toBe(true);
    expect(calls).toHaveLength(2);
  });
});

describe('handler errors and sensitive data', () => {
  it('returns sanitized structured errors and reports the raw error only to the host hook', async () => {
    const hook = vi.fn();
    const { registry } = setup({
      'studio.generate': (() => {
        const err = new Error('db password=hunter2') as Error & { code: string };
        err.code = 'QUOTA_EXCEEDED';
        throw err;
      }) as never,
    });
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x', apiKey: 'sk-secret' }, { onHandlerError: hook });
    expect(res.error).toEqual({ kind: 'handler-error', code: 'QUOTA_EXCEEDED' });
    expect(JSON.stringify(res)).not.toMatch(/hunter2|sk-secret/);
    expect(hook).toHaveBeenCalledOnce();
  });

  it('drops error codes that do not look like codes', async () => {
    const { registry } = setup({ 'studio.generate': (() => { throw Object.assign(new Error('x'), { code: 'user secret here' }); }) as never });
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' });
    expect(res.error).toEqual({ kind: 'handler-error' });
  });

  it('keeps sensitive values out of diagnostics and redacts them for logs', async () => {
    const { registry } = setup();
    const res = await dispatch(registry, 'n.go', 'studio.generate', { prompt: '', apiKey: 'sk-secret' });
    expect(JSON.stringify(res)).not.toContain('sk-secret');
    expect(redactSensitiveState(ui, { apiKey: 'sk-secret', prompt: 'p' })).toEqual({ apiKey: '[REDACTED]', prompt: 'p' });
    const withInputs = { ...ui, inputs: { token: { type: 'string' as const, sensitive: true } } };
    expect(redactSensitiveState(withInputs, { token: 't' }).token).toBe('[REDACTED]');
  });
});

describe('in-flight guard', () => {
  it('refuses a second dispatch from the same control while the first runs', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const { registry } = setup({ 'studio.generate': (async () => { await pending; return 'done'; }) as never });
    const guard = createDispatchGuard();
    const first = dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' }, { guard });
    const second = await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' }, { guard });
    expect(second.diagnostics[0].code).toBe('ACTION_IN_FLIGHT');
    release();
    expect((await first).dispatched).toBe(true);
    expect((await dispatch(registry, 'n.go', 'studio.generate', { prompt: 'x' }, { guard })).dispatched).toBe(true);
  });
});

describe('header actions', () => {
  it('dispatch only when the shell is rendered', async () => {
    const shellUi = { ...ui, shell: { id: 'sh', title: 'Shell', headerActions: [{ id: 'h.save', label: 'Save', action: { actionId: 'studio.generate' } }] } };
    const { registry } = setup();
    const run = (hostContext: ReturnType<typeof standalone>) =>
      dispatchDeclarativeAction({
        ui: shellUi, hostContext, registry, binding: { actionId: 'studio.generate' }, sourceNodeId: 'h.save', screenId: 's.main', state: {},
        resolvedTree: resolvePresentationTree({ ui: shellUi, hostContext, state: {} }),
      });
    expect((await run(standalone())).dispatched).toBe(true);
    expect((await run(hosted())).diagnostics[0].code).toBe('ACTION_SOURCE_UNAVAILABLE');
  });
});
