import React from 'react';
import { ResolvedTheme } from '@postcog/schemas';
import { Text, View } from 'react-native';
import { PteComponentProps } from './types';

export const PteUnknownComponentFallback: React.FC<PteComponentProps> = ({ node, theme }) => {
  return (
    <View
      testID={`pte-unknown-${node.spec.id}`}
      accessibilityRole="alert"
      accessibilityLabel={`Unsupported component ${node.spec.type}`}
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
          color: theme.colors.warning,
          fontFamily: theme.typography.fontFamilySans,
          fontSize: theme.typography.sizes.sm,
          fontWeight: theme.typography.weights.semibold,
        }}
      >
        [!] Unsupported component: {node.spec.type}
      </Text>
      <Text
        style={{
          color: theme.colors.textSecondary,
          fontFamily: theme.typography.fontFamilyMono,
          fontSize: theme.typography.sizes.xs,
          marginTop: theme.spacing.xs,
        }}
      >
        id={node.spec.id}
      </Text>
    </View>
  );
};

interface ErrorBoundaryProps {
  nodeId: string;
  componentType: string;
  theme: ResolvedTheme;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class PteComponentErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Component render failure',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.nodeId !== this.props.nodeId || prevProps.componentType !== this.props.componentType) {
      if (this.state.hasError) {
        this.setState({ hasError: false, errorMessage: '' });
      }
    }
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { theme, nodeId, componentType } = this.props;
    return (
      <View
        testID={`pte-error-fallback-${nodeId}`}
        accessibilityRole="alert"
        accessibilityLabel={`Component ${componentType} failed to render`}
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
          [!] Component error fallback ({componentType})
        </Text>
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.xs,
            marginTop: theme.spacing.xs,
          }}
        >
          {this.state.errorMessage}
        </Text>
      </View>
    );
  }
}
