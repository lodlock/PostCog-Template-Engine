// Screen 2: the same template hosted by a minimal host shell (plan §4.1.2, §4.2, §4.3, §4.5).
// The host renders tabs, navigation groups and badges in its menu, owns Back (App owns keyboard avoidance), and
// changes theme, appearance and density while the module keeps its drafts and navigation.
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { createHostedContext, type ResolvedPresentationTree } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import type { ThemeAppearanceMode } from '@postcog/schemas';
import { musicStudioUi, shippedThemes } from '../fixtures';
import { useScreenBack } from '../host/back';
import { Button, MenuLog, styles, useContentInsets, useHarnessState, useLog } from '../host/common';
import { confirmWithAlert, ErrorSummary, useHostActions } from '../host/dispatch';
import { MenuRow, ScreenMenu } from '../host/menu';
import { musicHandlers } from '../host/music-handlers';

export function HostedScreen() {
  const { state, setState, onStateChange } = useHarnessState(musicStudioUi);
  const { lines, log } = useLog('hosted');
  const contentInsets = useContentInsets();
  const [open, setOpen] = React.useState(true);
  const [scrollMode, setScrollMode] = React.useState<'renderer' | 'host'>('renderer');
  const [appearance, setAppearance] = React.useState<ThemeAppearanceMode>('light');
  const [themeIndex, setThemeIndex] = React.useState(0);
  const [density, setDensity] = React.useState<'comfortable' | 'compact'>('comfortable');
  const [level, setLevel] = React.useState<'standard' | 'advanced'>('standard');
  const [useHostDialog, setUseHostDialog] = React.useState(false);
  const [activeScreenId, setActiveScreenId] = React.useState<string | undefined>(undefined);
  const [screenStack, setScreenStack] = React.useState<string[]>([]);
  const [tree, setTree] = React.useState<ResolvedPresentationTree | undefined>(undefined);

  const hostContext = React.useMemo(
    () => createHostedContext({ hostId: 'harness.host', profileId: 'harness.hosted', appearance }),
    [appearance]
  );
  // Must be stable: a new object resolves a new tree, and onResolved stores that tree in state, so
  // building it during render would re-render this screen forever.
  const userCustomization = React.useMemo(
    () => ({ schemaVersion: '1.1.0' as const, profileId: 'harness.hosted', global: { density, presentationMode: level } }),
    [density, level]
  );
  const handlers = React.useMemo(() => musicHandlers(setState), [setState]);
  const { errors, rendererProps } = useHostActions({ ui: musicStudioUi, hostContext, state, onStateChange, handlers, log });

  // Host-owned Back: first the module's screen stack, then closing the module.
  useScreenBack(() => {
    if (open && screenStack.length > 0) {
      setActiveScreenId(screenStack[screenStack.length - 1]);
      setScreenStack((s) => s.slice(0, -1));
      log('back: previous module screen');
      return true;
    }
    if (open) {
      setOpen(false);
      log('back: closed module');
      return true;
    }
    return false;
  });

  const selectScreen = (screenId: string) => {
    const current = activeScreenId ?? tree?.activeScreenId;
    if (current && current !== screenId) setScreenStack((s) => [...s, current]);
    setActiveScreenId(screenId);
  };

  const hostTheme = shippedThemes[themeIndex % shippedThemes.length];

  const module = (
    <PteRenderer
      ui={musicStudioUi}
      hostContext={hostContext}
      hostTheme={hostTheme}
      userCustomization={userCustomization}
      state={state}
      activeScreenId={activeScreenId}
      scrollMode={scrollMode}
      contentInsets={contentInsets}
      onSelectScreen={selectScreen}
      onResolved={({ tree: next }) => setTree(next)}
      onConfirmAction={useHostDialog ? confirmWithAlert : undefined}
      {...rendererProps}
    />
  );

  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <MenuRow>
          <Button label={open ? 'Close module' : 'Open module'} onPress={() => setOpen((o) => !o)} />
          <Button label={`Theme: ${hostTheme.name}`} onPress={() => setThemeIndex((i) => i + 1)} />
          <Button label={`Appearance: ${appearance}`} onPress={() => setAppearance((a) => (a === 'light' ? 'dark' : 'light'))} />
          <Button label={`Density: ${density}`} onPress={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))} />
          <Button label={`Level: ${level}`} onPress={() => setLevel((l) => (l === 'standard' ? 'advanced' : 'standard'))} />
          <Button label={`Scroll: ${scrollMode}`} onPress={() => setScrollMode((m) => (m === 'renderer' ? 'host' : 'renderer'))} />
          <Button label={useHostDialog ? 'Confirm: host dialog' : 'Confirm: inline'} onPress={() => setUseHostDialog((v) => !v)} />
        </MenuRow>
        {open && tree ? (
          <MenuRow>
            {tree.visibleTabs.map((tab) => (
              <Button
                key={tab.id}
                label={tab.badge !== undefined ? `${tab.label} (${tab.badge})` : tab.label}
                selected={tab.screenId === tree.activeScreenId}
                onPress={() => selectScreen(tab.screenId)}
              />
            ))}
            {tree.navigationGroups.map((g) => (
              <Text key={g.id} style={styles.note}>
                {g.label}: {g.screenIds.length}
              </Text>
            ))}
          </MenuRow>
        ) : null}
        <MenuLog lines={lines} testID="hosted-log" />
      </ScreenMenu>
      {open ? <ErrorSummary errors={errors} /> : null}
      {open ? (
        scrollMode === 'host' ? (
          // In 'host' mode the renderer does not scroll; the host supplies the scroll view.
          <ScrollView key="host" style={styles.fill} keyboardShouldPersistTaps="handled">
            {module}
          </ScrollView>
        ) : (
          <View key="renderer" style={styles.fill}>
            {module}
          </View>
        )
      ) : (
        <Text style={styles.note}>Module closed. Drafts and navigation reset when the module is reopened.</Text>
      )}
    </View>
  );
}
