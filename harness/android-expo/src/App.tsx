// PTE Android harness (Stage 3A). Screens follow STAGE3_NATIVE_VALIDATION_PLAN.md §4.1.
import React from 'react';
import { BackHandler, StatusBar, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button, ButtonRow, styles } from './host/common';
import { StandaloneScreen } from './screens/StandaloneScreen';
import { HostedScreen } from './screens/HostedScreen';
import { DegradedScreen } from './screens/DegradedScreen';
import { LocalizationScreen } from './screens/LocalizationScreen';
import { PersistenceScreen } from './screens/PersistenceScreen';
import { SliderScreen } from './screens/SliderScreen';
import { WorkloadScreen } from './screens/WorkloadScreen';
import { ScalingScreen } from './screens/ScalingScreen';
import { NarrowWidthScreen } from './screens/NarrowWidthScreen';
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
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (history.length === 0) return false;
      setScreen(history[history.length - 1]);
      setHistory((h) => h.slice(0, -1));
      return true;
    });
    return () => sub.remove();
  }, [history]);

  const go = (next: ScreenKey) => {
    if (next === screen) return;
    setHistory((h) => [...h, screen]);
    setScreen(next);
  };
  const Active = SCREENS[screen].Component;

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: '#FFFFFF' }]}>
        <ButtonRow>
          {(Object.keys(SCREENS) as ScreenKey[]).map((key) => (
            <Button key={key} testID={`nav-${key}`} label={SCREENS[key].label} selected={key === screen} onPress={() => go(key)} />
          ))}
        </ButtonRow>
        <View style={styles.fill}>
          <Active />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
