import React, { useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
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
    <ScrollView
      testID={`pte-screen-${node.spec.id}`}
      style={{
        flex: 1,
        backgroundColor: resolveSurfaceColor(theme, node.spec.styleRefs?.surface, theme.colors.canvas),
      }}
      contentContainerStyle={{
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
    </ScrollView>
  );
};

export const PteVStack: React.FC<PteComponentProps> = ({ node, theme, renderChildren }) => {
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

export const PteHStack: React.FC<PteComponentProps> = ({ node, theme, renderChildren }) => {
  const { width } = useWindowDimensions();
  const stackVertical =
    width < 480 && node.spec.responsive?.compactStackDirection === 'vertical';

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
      accessibilityLabel={node.spec.accessibility?.label ?? node.spec.props?.label}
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
      {node.spec.props?.label ? (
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
          {node.spec.props.label}
        </Text>
      ) : null}
      {node.spec.props?.helperText ? (
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.xs,
            lineHeight: theme.typography.lineHeights.xs,
          }}
        >
          {node.spec.props.helperText}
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
      {node.spec.props?.label ? (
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
          {node.spec.props.label}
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
  const title = node.spec.props?.label ?? node.spec.accessibility?.label ?? node.spec.id;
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
        accessibilityLabel={`${title}, ${expanded ? 'expanded' : 'collapsed'}`}
        accessibilityHint={node.spec.accessibility?.hint ?? 'Double tap to expand or collapse section'}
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
  const items = node.spec.props?.tabItems ?? [];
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
