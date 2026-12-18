import React, { useCallback } from 'react';
import { ResolvedNode } from '@postcog/core';
import {
  PteComponentErrorBoundary,
  PteUnknownComponentFallback,
} from '@postcog/components-react-native';
import { usePteContext } from './context';

interface PteNodeViewProps {
  node: ResolvedNode;
  /** Field errors by state key; changes only when the host updates errors. */
  fieldErrors: Record<string, string>;
  /** Active screen id, for components that show selection (tabs). */
  activeScreenId: string;
}

/**
 * One resolved node. Memoized on node identity: the resolver's structural sharing keeps
 * unchanged nodes identical, so a keystroke re-renders only the edited field and its
 * ancestors (PTE-AUD-009).
 */
export const PteNodeView: React.FC<PteNodeViewProps> = React.memo(({ node, fieldErrors, activeScreenId }) => {
  const { theme, registry, callbacks } = usePteContext();

  const renderChildren = useCallback(
    (children: ResolvedNode[]): React.ReactNode =>
      children.map((child) => (
        <PteNodeView key={child.spec.id} node={child} fieldErrors={fieldErrors} activeScreenId={activeScreenId} />
      )),
    [fieldErrors, activeScreenId]
  );

  if (!node.visible) {
    return null;
  }

  // Degraded nodes (unknown semantics or unsupported types) always render the visible fallback.
  const Component = node.degraded ? undefined : registry.get(node.spec.type);

  return (
    <PteComponentErrorBoundary
      nodeId={node.spec.id}
      componentType={node.spec.type}
      theme={theme}
      message={callbacks.translate('pte.error.component', 'This part of the screen could not be displayed.')}
      onError={callbacks.onComponentError}
    >
      {Component ? (
        <Component node={node} theme={theme} callbacks={callbacks} renderChildren={renderChildren} />
      ) : (
        <PteUnknownComponentFallback node={node} theme={theme} callbacks={callbacks} renderChildren={renderChildren} />
      )}
    </PteComponentErrorBoundary>
  );
});

PteNodeView.displayName = 'PteNodeView';
