import React from 'react';
import { ActionBindingSpec, JsonPrimitive, ResolvedTheme } from '@postcog/schemas';
import { AppStateMap, ResolvedNode } from '@postcog/core';

export interface PteRenderCallbacks {
  state: AppStateMap;
  activeScreenId: string;
  fieldErrors: Record<string, string>;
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
