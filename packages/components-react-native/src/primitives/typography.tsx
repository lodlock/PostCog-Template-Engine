import React from 'react';
import { Text, View } from 'react-native';
import { mapAccessibilityRole, resolveToneColor } from '../style-helpers';
import { PteComponentProps } from '../types';

export const PteHeading: React.FC<PteComponentProps> = ({ node, theme }) => {
  const level = node.spec.accessibility?.headingLevel ?? 2;
  const fontSize =
    level === 1
      ? theme.typography.sizes.xxl
      : level === 2
        ? theme.typography.sizes.xl
        : level === 3
          ? theme.typography.sizes.lg
          : theme.typography.sizes.md;
  const lineHeight =
    level === 1
      ? theme.typography.lineHeights.xxl
      : level === 2
        ? theme.typography.lineHeights.xl
        : level === 3
          ? theme.typography.lineHeights.lg
          : theme.typography.lineHeights.md;

  return (
    <Text
      testID={`pte-heading-${node.spec.id}`}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'header')}
      accessibilityLabel={node.spec.accessibility?.label}
      style={{
        color: resolveToneColor(theme, node.spec.styleRefs?.tone),
        fontFamily: theme.typography.fontFamilySans,
        fontSize,
        lineHeight,
        fontWeight: theme.typography.weights.bold,
      }}
    >
      {node.resolvedText ?? node.spec.props?.label ?? ''}
    </Text>
  );
};

export const PteText: React.FC<PteComponentProps> = ({ node, theme }) => {
  return (
    <Text
      testID={`pte-text-${node.spec.id}`}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'text')}
      accessibilityLabel={node.spec.accessibility?.label}
      style={{
        color: resolveToneColor(theme, node.spec.styleRefs?.tone),
        fontFamily: theme.typography.fontFamilySans,
        fontSize: theme.typography.sizes.sm,
        lineHeight: theme.typography.lineHeights.sm,
        fontWeight: theme.typography.weights.regular,
      }}
    >
      {node.resolvedText ?? node.spec.props?.label ?? ''}
    </Text>
  );
};

export const PteStatusIndicator: React.FC<PteComponentProps> = ({ node, theme }) => {
  const tone = node.resolvedStatusTone ?? 'idle';
  const badge = (() => {
    switch (tone) {
      case 'running':
        return { bg: theme.colors.accentMuted, fg: theme.colors.accent, border: theme.colors.accent, glyph: '●' };
      case 'success':
        return { bg: theme.colors.successSurface, fg: theme.colors.success, border: theme.colors.success, glyph: '✓' };
      case 'warning':
        return { bg: theme.colors.warningSurface, fg: theme.colors.warning, border: theme.colors.warning, glyph: '⚠' };
      case 'danger':
        return { bg: theme.colors.dangerSurface, fg: theme.colors.danger, border: theme.colors.danger, glyph: '✕' };
      default:
        return { bg: theme.colors.surfaceMuted, fg: theme.colors.textSecondary, border: theme.colors.border, glyph: '○' };
    }
  })();

  const message = node.resolvedText ?? node.spec.props?.label ?? 'Idle';

  return (
    <View
      testID={`pte-status-${node.spec.id}`}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'summary')}
      accessibilityLabel={node.spec.accessibility?.label ?? `${tone}: ${message}`}
      accessibilityLiveRegion={node.spec.accessibility?.liveRegion ?? 'polite'}
      style={{
        backgroundColor: badge.bg,
        borderColor: badge.border,
        borderWidth: theme.borders.widths.thin,
        borderRadius: theme.borders.radii.md,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
      }}
    >
      <Text
        style={{
          color: badge.fg,
          fontFamily: theme.typography.fontFamilyMono,
          fontSize: theme.typography.sizes.sm,
          fontWeight: theme.typography.weights.bold,
        }}
      >
        {badge.glyph}
      </Text>
      <View style={{ flex: 1 }}>
        {node.spec.props?.label ? (
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontFamily: theme.typography.fontFamilySans,
              fontSize: theme.typography.sizes.xs,
              fontWeight: theme.typography.weights.semibold,
            }}
          >
            {node.spec.props.label}
          </Text>
        ) : null}
        <Text
          style={{
            color: badge.fg,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.sm,
            lineHeight: theme.typography.lineHeights.sm,
            fontWeight: theme.typography.weights.medium,
          }}
        >
          {message}
        </Text>
      </View>
    </View>
  );
};
