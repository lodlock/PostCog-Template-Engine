// PTE Android harness (Stage 3A). Screens follow STAGE3_NATIVE_VALIDATION_PLAN.md §4.1.
import React from 'react';
import { BackHandler, KeyboardAvoidingView, StatusBar, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BackContext, createBackDispatcher } from './host/back';
import { Button, styles } from './host/common';
import { HarnessMenu, MenuProvider, MenuRow } from './host/menu';
import { StandaloneScreen } from './screens/StandaloneScreen';
import { HostedScreen } from './screens/HostedScreen';
import { DegradedScreen } from './screens/DegradedScreen';
import { LocalizationScreen } from './screens/LocalizationScreen';
import { PersistenceScreen } from './screens/PersistenceScreen';
import { SliderScreen } from './screens/SliderScreen';
import { WorkloadScreen } from './screens/WorkloadScreen';
import { ScalingScreen } from './screens/ScalingScreen';
import { NarrowWidthScreen } from './screens/NarrowWidthScreen';
import { ChecksScreen } from './screens/ChecksScreen';
import { report } from './measurement/instrumentation';

const SCREENS = {
  standalone: { label: 'Standalone', Component: StandaloneScreen },
  hosted: { label: 'Hosted', Component: HostedScreen },
  degraded: { label: 'Degraded', Component: DegradedScreen },
  localization: { label: 'Language', Component: LocalizationScreen },
  persistence: { label: 'Persistence', Component: PersistenceScreen },
  slider: { label: 'Slider', Component: SliderScreen },
  workload: { label: 'Workload', Component: WorkloadScreen },
  scaling: { label: 'Scaling', Component: ScalingScreen },
  checks: { label: 'Checks', Component: ChecksScreen },
  narrow: { label: 'Narrow', Component: NarrowWidthScreen },
} as const;
type ScreenKey = keyof typeof SCREENS;

const appStart = performance.now();

export default function App() {
  const [screen, setScreen] = React.useState<ScreenKey>('standalone');
  const [history, setHistory] = React.useState<ScreenKey[]>([]);

  React.useEffect(() => {
    report('first-render', { sinceJsStartMs: Math.round(performance.now() - appStart) });
  }, []);

  // The harness is the host: it owns Android Back for its own screen stack. PTE registers none.
  // The active screen is asked first (BackContext); this listener is registered once.
  const [back] = React.useState(createBackDispatcher);
  const historyRef = React.useRef(history);
  historyRef.current = history;
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (back.dispatch()) return true;
      const previous = historyRef.current;
      if (previous.length === 0) return false;
      setScreen(previous[previous.length - 1]);
      setHistory(previous.slice(0, -1));
      return true;
    });
    return () => sub.remove();
  }, [back]);

  const go = (next: ScreenKey) => {
    if (next === screen) return;
    setHistory((h) => [...h, screen]);
    setScreen(next);
  };
  const Active = SCREENS[screen].Component;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      {/* Keyboard avoidance for every screen, once, at the window root: KeyboardAvoidingView compares
          its own frame with the keyboard's screen position, so it is only exact where the two share
          an origin. Android 16 enforces edge-to-edge and does not resize the window. */}
      <KeyboardAvoidingView behavior="padding" style={[styles.fill, { backgroundColor: '#FFFFFF' }]}>
        <SafeAreaView edges={['top', 'left', 'right']} style={styles.fill}>
          <BackContext.Provider value={back}>
            <MenuProvider>
              {/* The menu layer fills this view, so its button stays clear of the safe-area insets. */}
              <View style={styles.fill}>
                <View style={styles.fill}>
                  <Active />
                </View>
                <HarnessMenu
                  screens={(close) => (
                    <MenuRow>
                      {(Object.keys(SCREENS) as ScreenKey[]).map((key) => (
                        <Button
                          key={key}
                          testID={`nav-${key}`}
                          label={SCREENS[key].label}
                          selected={key === screen}
                          onPress={() => {
                            close();
                            go(key);
                          }}
                        />
                      ))}
                    </MenuRow>
                  )}
                />
              </View>
            </MenuProvider>
          </BackContext.Provider>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </SafeAreaProvider>
  );
}
