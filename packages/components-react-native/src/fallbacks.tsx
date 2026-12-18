import React from 'react';
import { ResolvedTheme } from '@postcog/schemas';
import { Text, View } from 'react-native';
import { PteComponentProps } from './types';

/**
 * Shown for unknown component types and for nodes degraded by forward-compatibility
 * normalization. The element is visibly unavailable and never acts (its action is refused by
 * dispatch as well).
 */
export const PteUnknownComponentFallback: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const label = node.text.label ?? node.text.accessibilityLabel;
  const message = callbacks.translate(
    'pte.fallback.unavailable',
    label ? '{label} is not available in this version.' : 'This element is not available in this version.',
    label ? { label } : undefined
  );
  return (
    <View
      testID={`pte-unknown-${node.spec.id}`}
      accessibilityRole="text"
      accessibilityLabel={message}
      accessibilityState={{ disabled: true }}
      style={{
        backgroundColor: theme.colors.warningSurface,
        borderColor: theme.colors.warning,
        borderWidth: theme.borders.widths.thin,
        borderRadius: theme.borders.radii.md,
        padding: theme.spacing.md,
      }}
    >
      <Text
        style={{
          color: theme.colors.textPrimary,
          fontFamily: theme.typography.fontFamilySans,
          fontSize: theme.typography.sizes.sm,
          fontWeight: theme.typography.weights.semibold,
        }}
      >
        {message}
      </Text>
    </View>
  );
};

interface ErrorBoundaryProps {
  nodeId: string;
  componentType: string;
  theme: ResolvedTheme;
  /** Localized generic message. The error text itself is never rendered (PTE-AUD-029). */
  message?: string;
  onError?: (error: unknown, info: { nodeId: string; componentType: string }) => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class PteComponentErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    try {
      this.props.onError?.(error, { nodeId: this.props.nodeId, componentType: this.props.componentType });
    } catch {
      // A failing host hook must not break rendering.
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.nodeId !== this.props.nodeId || prevProps.componentType !== this.props.componentType) {
      if (this.state.hasError) {
        this.setState({ hasError: false });
      }
    }
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { theme, nodeId, message } = this.props;
    const text = message ?? 'This part of the screen could not be displayed.';
    return (
      <View
        testID={`pte-error-fallback-${nodeId}`}
        accessibilityRole="alert"
        accessibilityLabel={text}
        style={{
          backgroundColor: theme.colors.dangerSurface,
          borderColor: theme.colors.danger,
          borderWidth: theme.borders.widths.thin,
          borderRadius: theme.borders.radii.md,
          padding: theme.spacing.md,
        }}
      >
        <Text
          style={{
            color: theme.colors.danger,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.sm,
            fontWeight: theme.typography.weights.semibold,
          }}
        >
          {text}
        </Text>
      </View>
    );
  }
}
