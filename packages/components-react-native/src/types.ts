import React from 'react';
import { ActionBindingSpec, JsonPrimitive, ResolvedTheme } from '@postcog/schemas';
import { AppStateMap, ResolvedNode } from '@postcog/core';

/**
 * Renderer callbacks. The object is stable for the renderer's lifetime: `state`,
 * `activeScreenId` and `fieldErrors` are getters that return current values. Components must
 * render from their `node` (boundValue, resolvedText, text, options) and use `state` only in
 * event handlers, otherwise memoized nodes can show stale data (PTE-AUD-009).
 */
export interface PteRenderCallbacks {
  readonly state: AppStateMap;
  readonly activeScreenId: string;
  readonly fieldErrors: Record<string, string>;
  /** Localizes engine-provided text (`pte.*` keys) with `{name}` parameters. */
  translate: (key: string, fallback: string, params?: Record<string, string | number>) => string;
  /** Reports a component render failure to the host. The error is never shown to the user. */
  onComponentError?: (error: unknown, info: { nodeId: string; componentType: string }) => void;
  onStateChange: (stateKey: string, value: JsonPrimitive | JsonPrimitive[]) => void;
  onDispatchAction: (binding: ActionBindingSpec, sourceNodeId: string) => void;
  onTogglePanelCollapse: (nodeId: string, nextCollapsed: boolean) => void;
  onSelectScreen: (screenId: string) => void;
}

export interface PteComponentProps {
  node: ResolvedNode;
  theme: ResolvedTheme;
  callbacks: PteRenderCallbacks;
  renderChildren: (children: ResolvedNode[]) => React.ReactNode;
}

export type PteComponent = React.ComponentType<PteComponentProps>;
