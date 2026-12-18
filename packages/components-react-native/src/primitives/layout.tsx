import React, { useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import {
  buildCardSurfaceStyle,
  mapAccessibilityRole,
  resolveAlignItems,
  resolveJustifyContent,
  resolveMinTouchTarget,
  resolveSpacing,
  resolveSurfaceColor,
} from '../style-helpers';
import { PteComponentProps } from '../types';

export const PteScreen: React.FC<PteComponentProps> = ({ node, theme, renderChildren }) => {
  const maxWidth = node.spec.responsive?.maxContentWidth;
  return (
    // A plain View: the renderer (or the host) owns the single vertical scroll container
    // (PTE-AUD-010), so a nested `screen` node never creates a second ScrollView.
    <View
      testID={`pte-screen-${node.spec.id}`}
      style={{
        backgroundColor: resolveSurfaceColor(theme, node.spec.styleRefs?.surface, theme.colors.canvas),
        padding: resolveSpacing(theme, node.spec.styleRefs?.padding, theme.spacing.lg),
        alignItems: maxWidth ? 'center' : 'stretch',
      }}
    >
      <View
        style={{
          width: '100%',
          maxWidth,
          gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.md),
        }}
      >
        {renderChildren(node.children)}
      </View>
    </View>
  );
};

/** Width classes for responsive.columns. Compact covers narrow phones (< 600 dp). */
export function resolveWidthClass(width: number): 'compact' | 'regular' | 'expanded' {
  if (width < 600) return 'compact';
  if (width < 840) return 'regular';
  return 'expanded';
}

/**
 * Number of columns for a container (PTE-AUD-012). Compact defaults to 1 so narrow Android
 * displays never get squeezed multi-column rows; larger classes inherit the next smaller value.
 */
export function resolveColumnCount(columns: { compact?: number; regular?: number; expanded?: number } | undefined, width: number): number {
  if (!columns) return 1;
  const cls = resolveWidthClass(width);
  const compact = columns.compact ?? 1;
  const regular = columns.regular ?? compact;
  const expanded = columns.expanded ?? regular;
  return Math.max(1, cls === 'compact' ? compact : cls === 'regular' ? regular : expanded);
}

const PteColumnGrid: React.FC<PteComponentProps & { count: number }> = ({ node, theme, renderChildren, count }) => {
  const gap = resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm);
  const visible = node.children.filter((c) => c.visible);
  return (
    <View
      testID={`pte-grid-${node.spec.id}`}
      style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -gap / 2 }}
    >
      {visible.map((child) => (
        <View key={child.spec.id} style={{ width: `${100 / count}%`, paddingHorizontal: gap / 2, paddingBottom: gap }}>
          {renderChildren([child])}
        </View>
      ))}
    </View>
  );
};

export const PteVStack: React.FC<PteComponentProps> = (props) => {
  const { node, theme, renderChildren } = props;
  const { width } = useWindowDimensions();
  const columns = resolveColumnCount(node.spec.responsive?.columns, width);
  if (columns > 1) return <PteColumnGrid {...props} count={columns} />;
  return (
    <View
      testID={`pte-vstack-${node.spec.id}`}
      style={{
        flexDirection: 'column',
        gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm),
        padding: resolveSpacing(theme, node.spec.styleRefs?.padding, theme.spacing.none),
        alignItems: resolveAlignItems(node.spec.styleRefs?.align),
        justifyContent: resolveJustifyContent(node.spec.styleRefs?.justify),
        flex: node.spec.styleRefs?.flex,
      }}
    >
      {renderChildren(node.children)}
    </View>
  );
};

export const PteHStack: React.FC<PteComponentProps> = (props) => {
  const { node, theme, renderChildren } = props;
  const { width } = useWindowDimensions();
  if (node.spec.responsive?.columns) {
    const columns = resolveColumnCount(node.spec.responsive.columns, width);
    return <PteColumnGrid {...props} count={columns} />;
  }
  const stackVertical =
    resolveWidthClass(width) === 'compact' && width < 480 && node.spec.responsive?.compactStackDirection === 'vertical';

  return (
    <View
      testID={`pte-hstack-${node.spec.id}`}
      style={{
        flexDirection: stackVertical ? 'column' : 'row',
        flexWrap: node.spec.styleRefs?.wrap ? 'wrap' : 'nowrap',
        gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm),
        padding: resolveSpacing(theme, node.spec.styleRefs?.padding, theme.spacing.none),
        alignItems: resolveAlignItems(node.spec.styleRefs?.align) ?? (stackVertical ? 'stretch' : 'center'),
        justifyContent: resolveJustifyContent(node.spec.styleRefs?.justify),
        flex: node.spec.styleRefs?.flex,
      }}
    >
      {renderChildren(node.children)}
    </View>
  );
};

export const PteSection: React.FC<PteComponentProps> = ({ node, theme, renderChildren }) => {
  const sectionTokens = theme.components.section;
  return (
    <View
      testID={`pte-section-${node.spec.id}`}
      accessible={false}
      accessibilityLabel={node.text.accessibilityLabel ?? node.text.label}
      style={{
        backgroundColor: resolveSurfaceColor(theme, node.spec.styleRefs?.surface, theme.colors.surface),
        borderColor: theme.colors.border,
        borderWidth: theme.borders.widths[sectionTokens.borderWidthKey ?? 'thin'],
        borderRadius: theme.borders.radii[sectionTokens.radiusKey ?? 'lg'],
        padding: resolveSpacing(
          theme,
          node.spec.styleRefs?.padding,
          theme.spacing[sectionTokens.paddingKey ?? 'md']
        ),
        gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm),
      }}
    >
      {node.text.label ? (
        <Text
          accessibilityRole="header"
          style={{
            color: theme.colors.textPrimary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.md,
            lineHeight: theme.typography.lineHeights.md,
            fontWeight: theme.typography.weights.semibold,
          }}
        >
          {node.text.label}
        </Text>
      ) : null}
      {node.text.helperText ? (
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.xs,
            lineHeight: theme.typography.lineHeights.xs,
          }}
        >
          {node.text.helperText}
        </Text>
      ) : null}
      {renderChildren(node.children)}
    </View>
  );
};

export const PteCard: React.FC<PteComponentProps> = ({ node, theme, renderChildren }) => {
  const cardStyle = buildCardSurfaceStyle(theme, node.spec.styleRefs?.surface);
  return (
    <View
      testID={`pte-card-${node.spec.id}`}
      style={{
        ...cardStyle,
        gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm),
      }}
    >
      {node.text.label ? (
        <Text
          accessibilityRole="header"
          style={{
            color: theme.colors.textPrimary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.md,
            lineHeight: theme.typography.lineHeights.md,
            fontWeight: theme.typography.weights.semibold,
          }}
        >
          {node.text.label}
        </Text>
      ) : null}
      {renderChildren(node.children)}
    </View>
  );
};

export const PteDivider: React.FC<PteComponentProps> = ({ node, theme }) => {
  return (
    <View
      testID={`pte-divider-${node.spec.id}`}
      style={{
        height: Math.max(1, theme.borders.widths.thin),
        backgroundColor: theme.colors.divider,
        marginVertical: resolveSpacing(theme, node.spec.styleRefs?.padding, theme.spacing.xs),
      }}
    />
  );
};

export const PteCollapsiblePanel: React.FC<PteComponentProps> = ({
  node,
  theme,
  callbacks,
  renderChildren,
}) => {
  const [focused, setFocused] = useState(false);
  const panelTokens = theme.components.panel;
  const minTouch = resolveMinTouchTarget(theme);
  const title = node.text.label ?? node.text.accessibilityLabel ?? node.spec.id;
  const expanded = !node.collapsed;

  return (
    <View
      testID={`pte-panel-${node.spec.id}`}
      style={{
        backgroundColor: resolveSurfaceColor(theme, node.spec.styleRefs?.surface, theme.colors.surfaceMuted),
        borderColor: focused ? theme.colors.focus : theme.colors.border,
        borderWidth: focused ? theme.states.focusRingWidth : theme.borders.widths[panelTokens.borderWidthKey ?? 'thin'],
        borderRadius: theme.borders.radii[panelTokens.radiusKey ?? 'md'],
        overflow: 'hidden',
      }}
    >
      <Pressable
        testID={`pte-panel-toggle-${node.spec.id}`}
        accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'button')}
        // State is conveyed once, through accessibilityState (PTE-AUD-028).
        accessibilityLabel={title}
        accessibilityHint={node.text.accessibilityHint ?? 'Double tap to expand or collapse section'}
        accessibilityState={{ expanded }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => callbacks.onTogglePanelCollapse(node.spec.id, !node.collapsed)}
        style={{
          minHeight: minTouch,
          paddingHorizontal: theme.spacing[panelTokens.paddingKey ?? 'md'],
          paddingVertical: theme.spacing.sm,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: theme.colors.surface,
        }}
      >
        <Text
          style={{
            color: theme.colors.textPrimary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.sm,
            lineHeight: theme.typography.lineHeights.sm,
            fontWeight: theme.typography.weights.semibold,
            flex: 1,
          }}
        >
          {title}
        </Text>
        <Text
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={{
            color: theme.colors.accent,
            fontFamily: theme.typography.fontFamilyMono,
            fontSize: theme.typography.sizes.sm,
            fontWeight: theme.typography.weights.bold,
            marginLeft: theme.spacing.sm,
          }}
        >
          {expanded ? '▼' : '▶'}
        </Text>
      </Pressable>
      {expanded ? (
        <View
          testID={`pte-panel-body-${node.spec.id}`}
          style={{
            padding: theme.spacing[panelTokens.paddingKey ?? 'md'],
            gap: resolveSpacing(theme, node.spec.styleRefs?.gap, theme.spacing.sm),
            borderTopWidth: theme.borders.widths.thin,
            borderTopColor: theme.colors.divider,
          }}
        >
          {renderChildren(node.children)}
        </View>
      ) : null}
    </View>
  );
};

export const PteTabs: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  // Localized items; selecting one asks the renderer, which defers to the host's
  // onSelectScreen when supplied, so hosts keep ownership of outer navigation.
  const items = node.tabItems ?? node.spec.props?.tabItems ?? [];
  const tabsTokens = theme.components.tabs;
  const minTouch = resolveMinTouchTarget(theme);

  return (
    <View
      testID={`pte-tabs-${node.spec.id}`}
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: theme.spacing.xs,
        backgroundColor: theme.colors.surfaceMuted,
        padding: theme.spacing[tabsTokens.paddingKey ?? 'xs'],
        borderRadius: theme.borders.radii[tabsTokens.radiusKey ?? 'md'],
        borderColor: theme.colors.border,
        borderWidth: theme.borders.widths[tabsTokens.borderWidthKey ?? 'thin'],
      }}
    >
      {items.map((tab) => {
        const selected = callbacks.activeScreenId === tab.screenId;
        return (
          <Pressable
            key={tab.id}
            testID={`pte-tab-${tab.id}`}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => callbacks.onSelectScreen(tab.screenId)}
            style={{
              minHeight: minTouch,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.sm,
              borderRadius: theme.borders.radii.sm,
              backgroundColor: selected ? theme.colors.accent : 'transparent',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text
              style={{
                color: selected ? theme.colors.textOnAccent : theme.colors.textPrimary,
                fontFamily: theme.typography.fontFamilySans,
                fontSize: theme.typography.sizes.sm,
                lineHeight: theme.typography.lineHeights.sm,
                fontWeight: selected ? theme.typography.weights.semibold : theme.typography.weights.medium,
              }}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};
