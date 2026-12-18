import React, { useCallback } from 'react';
import { ResolvedNode } from '@postcog/core';
import {
  PteComponentErrorBoundary,
  PteUnknownComponentFallback,
} from '@postcog/components-react-native';
import { usePteContext } from './context';

interface PteNodeViewProps {
  node: ResolvedNode;
}

export const PteNodeView: React.FC<PteNodeViewProps> = React.memo(({ node }) => {
  const { theme, registry, callbacks } = usePteContext();

  const renderChildren = useCallback(
    (children: ResolvedNode[]): React.ReactNode =>
      children.map((child) => <PteNodeView key={child.spec.id} node={child} />),
    []
  );

  if (!node.visible) {
    return null;
  }

  const Component = registry.get(node.spec.type);

  return (
    <PteComponentErrorBoundary
      nodeId={node.spec.id}
      componentType={node.spec.type}
      theme={theme}
    >
      {Component ? (
        <Component
          node={node}
          theme={theme}
          callbacks={callbacks}
          renderChildren={renderChildren}
        />
      ) : (
        <PteUnknownComponentFallback
          node={node}
          theme={theme}
          callbacks={callbacks}
          renderChildren={renderChildren}
        />
      )}
    </PteComponentErrorBoundary>
  );
});

PteNodeView.displayName = 'PteNodeView';
