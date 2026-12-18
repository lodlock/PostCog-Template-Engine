// Screen 2: the same template hosted by a minimal host shell (plan §4.1.2, §4.2, §4.3, §4.5).
// The host renders tabs, navigation groups and badges, owns Back and keyboard avoidance, and
// changes theme, appearance and density while the module keeps its drafts and navigation.
import React from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createHostedContext, type ResolvedPresentationTree } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import type { ThemeAppearanceMode } from '@postcog/schemas';
import { musicStudioUi, shippedThemes } from '../fixtures';
import { Button, ButtonRow, LogView, styles, useHarnessState, useLog } from '../host/common';

export function HostedScreen() {
  const { state, onStateChange } = useHarnessState(musicStudioUi);
  const insets = useSafeAreaInsets();
  const { lines, log } = useLog('hosted');
  const [open, setOpen] = React.useState(true);
  const [scrollMode, setScrollMode] = React.useState<'renderer' | 'host'>('renderer');
  const [appearance, setAppearance] = React.useState<ThemeAppearanceMode>('light');
  const [themeIndex, setThemeIndex] = React.useState(0);
  const [density, setDensity] = React.useState<'comfortable' | 'compact'>('comfortable');
  const [useHostDialog, setUseHostDialog] = React.useState(false);
  const [activeScreenId, setActiveScreenId] = React.useState<string | undefined>(undefined);
  const [screenStack, setScreenStack] = React.useState<string[]>([]);
  const [tree, setTree] = React.useState<ResolvedPresentationTree | undefined>(undefined);

  const hostContext = React.useMemo(
    () => createHostedContext({ hostId: 'harness.host', profileId: 'harness.hosted', appearance }),
    [appearance]
  );

  // Host-owned Back: first the module's screen stack, then closing the module.
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screenStack.length > 0) {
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
    return () => sub.remove();
  }, [screenStack, open, log]);

  const selectScreen = (screenId: string) => {
    const current = activeScreenId ?? tree?.activeScreenId;
    if (current && current !== screenId) setScreenStack((s) => [...s, current]);
    setActiveScreenId(screenId);
  };

  const hostTheme = shippedThemes[themeIndex % shippedThemes.length];

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'android' ? 'height' : 'padding'}>
      <ButtonRow>
        <Button label={open ? 'Close module' : 'Open module'} onPress={() => setOpen((o) => !o)} />
        <Button label={`Theme: ${hostTheme.name}`} onPress={() => setThemeIndex((i) => i + 1)} />
        <Button label={`Appearance: ${appearance}`} onPress={() => setAppearance((a) => (a === 'light' ? 'dark' : 'light'))} />
        <Button label={`Density: ${density}`} onPress={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))} />
        <Button label={`Scroll: ${scrollMode}`} onPress={() => setScrollMode((m) => (m === 'renderer' ? 'host' : 'renderer'))} />
        <Button label={useHostDialog ? 'Confirm: host dialog' : 'Confirm: inline'} onPress={() => setUseHostDialog((v) => !v)} />
      </ButtonRow>
      {open && tree ? (
        <ButtonRow>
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
        </ButtonRow>
      ) : null}
      {open ? (
        <View style={styles.fill}>
          <PteRenderer
            ui={musicStudioUi}
            hostContext={hostContext}
            hostTheme={hostTheme}
            userCustomization={{ schemaVersion: '1.1.0', profileId: 'harness.hosted', global: { density } }}
            state={state}
            activeScreenId={activeScreenId}
            scrollMode={scrollMode}
            contentInsets={{ bottom: insets.bottom }}
            onStateChange={onStateChange}
            onSelectScreen={selectScreen}
            onResolved={({ tree: next }) => setTree(next)}
            onConfirmAction={
              useHostDialog
                ? (request) =>
                    new Promise<boolean>((resolve) => {
                      Alert.alert(request.title, request.message, [
                        { text: request.cancelLabel, style: 'cancel', onPress: () => resolve(false) },
                        { text: request.confirmLabel, onPress: () => resolve(true) },
                      ], { cancelable: true, onDismiss: () => resolve(false) });
                    })
                : undefined
            }
            onDispatchAction={(binding, source, _tree, meta) => log(`dispatch ${binding.actionId} from ${source} confirmed=${String(meta.confirmed)}`)}
          />
        </View>
      ) : (
        <Text style={styles.note}>Module closed. Drafts and navigation reset when the module is reopened.</Text>
      )}
      <LogView lines={lines} />
    </KeyboardAvoidingView>
  );
}
