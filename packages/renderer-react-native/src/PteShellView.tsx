import React from 'react';
import { PostCogUiDefinition, ResolvedTheme } from '@postcog/schemas';
import { ResolvedPresentationTree } from '@postcog/core';
import { PteRenderCallbacks, resolveMinTouchTarget } from '@postcog/components-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';

export interface PteShellViewProps {
  ui: PostCogUiDefinition;
  resolvedTree: ResolvedPresentationTree;
  theme: ResolvedTheme;
  callbacks: PteRenderCallbacks;
  children: React.ReactNode;
  /** As on `PteRenderer`. In 'host' mode the host scrolls the header together with the content. */
  scrollMode?: 'renderer' | 'host';
}

/** Height in dp that the content keeps before the header takes its own: a labelled field. */
const MIN_CONTENT_HEIGHT = 96;

/**
 * Standalone application shell rendered only when resolvedTree.renderShell === true.
 * Suppressed in hosted mode so modules do not create a duplicate toolbar or nav shell.
 */
export const PteShellView: React.FC<PteShellViewProps> = ({
  ui,
  resolvedTree,
  theme,
  callbacks,
  children,
  scrollMode = 'renderer',
}) => {
  const minTouch = resolveMinTouchTarget(theme);
  const t = resolvedTree.translator;
  const shellTitle = resolvedTree.shell?.title ?? t.t(ui.titleKey, ui.title) ?? ui.title;
  const shellSubtitle = resolvedTree.shell ? resolvedTree.shell.subtitle : t.t(ui.descriptionKey, ui.description);
  const headerActions = resolvedTree.shell?.headerActions ?? [];
  const navStyle = ui.shell?.navigationStyle ?? 'tabs';
  const ownsScroll = scrollMode === 'renderer';
  const showTabs = navStyle !== 'none' && resolvedTree.visibleTabs.length > 0;

  const headerFrame = {
    backgroundColor: theme.colors.surface,
    borderBottomColor: theme.colors.divider,
    borderBottomWidth: theme.borders.widths.thin,
  };
  const headerPadding = {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.sm,
  };
  const header = (
    <>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: theme.spacing.sm,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: theme.colors.textPrimary,
              fontFamily: theme.typography.fontFamilySans,
              fontSize: theme.typography.sizes.lg,
              lineHeight: theme.typography.lineHeights.lg,
              fontWeight: theme.typography.weights.bold,
            }}
          >
            {shellTitle}
          </Text>
          {shellSubtitle ? (
            <Text
              style={{
                color: theme.colors.textSecondary,
                fontFamily: theme.typography.fontFamilySans,
                fontSize: theme.typography.sizes.xs,
                lineHeight: theme.typography.lineHeights.xs,
              }}
            >
              {shellSubtitle}
            </Text>
          ) : null}
        </View>

        {headerActions.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: theme.spacing.xs }}>
            {headerActions.map((item) => (
              <Pressable
                key={item.id}
                testID={`pte-shell-action-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={() => callbacks.onDispatchAction(item.spec.action, item.id)}
                style={{
                  minHeight: minTouch,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.borders.radii[theme.components.button.radiusKey ?? 'md'],
                  borderWidth: theme.borders.widths.thin,
                  borderColor: theme.colors.borderStrong,
                  backgroundColor: theme.colors.surfaceMuted,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    color: theme.colors.textPrimary,
                    fontFamily: theme.typography.fontFamilySans,
                    fontSize: theme.typography.sizes.xs,
                    fontWeight: theme.typography.weights.semibold,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      {showTabs ? (
        <View
          testID="pte-shell-tabs"
          accessibilityRole="tablist"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: theme.spacing.xs,
          }}
        >
          {resolvedTree.visibleTabs.map((tab) => {
            const selected = resolvedTree.activeScreenId === tab.screenId;
            return (
              <Pressable
                key={tab.id}
                testID={`pte-shell-tab-${tab.id}`}
                accessibilityRole="tab"
                accessibilityLabel={tab.badge !== undefined ? `${tab.label}, ${tab.badge}` : tab.label}
                accessibilityState={{ selected }}
                onPress={() => callbacks.onSelectScreen(tab.screenId)}
                style={{
                  minHeight: minTouch,
                  paddingHorizontal: theme.spacing.md,
                  borderRadius: theme.borders.radii[theme.components.tabs.radiusKey ?? 'md'],
                  backgroundColor: selected ? theme.colors.accent : theme.colors.surfaceMuted,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    color: selected ? theme.colors.textOnAccent : theme.colors.textPrimary,
                    fontFamily: theme.typography.fontFamilySans,
                    fontSize: theme.typography.sizes.sm,
                    fontWeight: selected ? theme.typography.weights.semibold : theme.typography.weights.medium,
                  }}
                >
                  {tab.label}
                  {tab.badge !== undefined ? ` (${tab.badge})` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </>
  );

  return (
    <View
      testID={`pte-shell-${ui.shell?.id ?? ui.id}`}
      style={{
        flex: 1,
        backgroundColor: theme.colors.canvas,
      }}
    >
      {/* Standalone only: hosts render their own outer navigation from tree.visibleTabs and
          tree.navigationGroups. */}
      {/* When the shell is too short for both (landscape with the keyboard open), the header shrinks
          and scrolls, and the content keeps its height. This is one flex layout, so a focused field
          is neither remounted nor given zero height. */}
      {ownsScroll ? (
        <ScrollView
          testID="pte-shell-header"
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0, flexShrink: 1000, ...headerFrame }}
          contentContainerStyle={headerPadding}
        >
          {header}
        </ScrollView>
      ) : (
        <View testID="pte-shell-header" style={{ ...headerFrame, ...headerPadding }}>
          {header}
        </View>
      )}

      <View
        testID="pte-shell-content"
        style={ownsScroll ? { flexGrow: 1, flexShrink: 1, flexBasis: MIN_CONTENT_HEIGHT } : { flex: 1 }}
      >
        {children}
      </View>
    </View>
  );
};
