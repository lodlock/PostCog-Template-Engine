// Shared host-side pieces of the harness. The harness plays the HOST: keyboard avoidance,
// Android Back and outer navigation are implemented here, never inside PTE (PTE-AUD-010).
import React from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { JsonPrimitive, PostCogUiDefinition } from '@postcog/schemas';

export type HarnessState = Record<string, JsonPrimitive | JsonPrimitive[]>;

export function initialStateOf(ui: PostCogUiDefinition): HarnessState {
  const defaults = (ui.defaults as { stateDefaults?: HarnessState } | undefined)?.stateDefaults;
  return { ...(defaults ?? {}) };
}

export function useHarnessState(ui: PostCogUiDefinition) {
  const [state, setState] = React.useState<HarnessState>(() => initialStateOf(ui));
  const onStateChange = React.useCallback((key: string, value: JsonPrimitive | JsonPrimitive[]) => {
    setState((prev) => ({ ...prev, [key]: value }));
  }, []);
  return { state, setState, onStateChange };
}

export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setVisible(true)),
      Keyboard.addListener('keyboardDidHide', () => setVisible(false)),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return visible;
}

/** `contentInsets` for a renderer that reaches the bottom edge. The open keyboard covers the navigation bar. */
export function useContentInsets(): { bottom: number } {
  const { bottom } = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  return React.useMemo(() => ({ bottom: keyboardVisible ? 0 : bottom }), [bottom, keyboardVisible]);
}

export function Button(props: { label: string; onPress: () => void; selected?: boolean; testID?: string; disabled?: boolean }) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityState={{ selected: props.selected, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={[styles.button, props.selected ? styles.buttonSelected : null, props.disabled ? styles.buttonDisabled : null]}
    >
      <Text style={[styles.buttonText, props.selected ? styles.buttonTextSelected : null]}>{props.label}</Text>
    </Pressable>
  );
}

export function ButtonRow(props: { children: React.ReactNode }) {
  return (
    // ScrollView grows by default; a button row takes only the height of its buttons (H-1).
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.fixed}
      contentContainerStyle={styles.row}
    >
      {props.children}
    </ScrollView>
  );
}

/** The newest log lines, for the harness menu. logcat has every line. */
export function MenuLog(props: { lines: string[]; testID?: string }) {
  if (props.lines.length === 0) return null;
  return (
    <View testID={props.testID} style={styles.log}>
      {props.lines
        .slice(-6)
        .reverse()
        .map((line, i) => (
          <Text key={`${i}-${line}`} style={styles.logLine}>
            {line}
          </Text>
        ))}
    </View>
  );
}

export function LogView(props: { lines: string[]; testID?: string }) {
  // Bounded height, newest line first, so a growing log never squeezes the module (H-4). Hidden
  // while typing: the module needs the space above the keyboard. logcat has every line.
  const { bottom } = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  if (keyboardVisible || props.lines.length === 0) return <View style={{ height: keyboardVisible ? 0 : bottom }} />;
  return (
    <ScrollView testID={props.testID} nestedScrollEnabled style={[styles.fixed, styles.log, { maxHeight: 112, marginBottom: 12 + bottom }]}>
      {props.lines
        .slice(-12)
        .reverse()
        .map((line, i) => (
          <Text key={`${i}-${line}`} style={styles.logLine}>
            {line}
          </Text>
        ))}
    </ScrollView>
  );
}

export function useLog(tag: string) {
  const [lines, setLines] = React.useState<string[]>([]);
  const log = React.useCallback(
    (line: string) => {
      // eslint-disable-next-line no-console
      console.log(`PTE_HARNESS ${tag} ${line}`);
      setLines((prev) => [...prev.slice(-50), line]);
    },
    [tag]
  );
  return { lines, log };
}

export const styles = StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  button: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#94A3B8',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSelected: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#0F172A', fontSize: 15, fontWeight: '600' },
  buttonTextSelected: { color: '#FFFFFF' },
  fixed: { flexGrow: 0, flexShrink: 0 },
  log: { margin: 12, padding: 8, borderRadius: 8, backgroundColor: '#0F172A' },
  logLine: { color: '#E2E8F0', fontFamily: 'monospace', fontSize: 12 },
  errorSummary: { marginHorizontal: 12, marginVertical: 4, padding: 8, borderRadius: 8, borderWidth: 1, borderColor: '#B91C1C', backgroundColor: '#FEF2F2' },
  errorText: { color: '#7F1D1D', fontSize: 13 },
  heading: { fontSize: 17, fontWeight: '700', color: '#0F172A', paddingHorizontal: 12, paddingTop: 8 },
  note: { fontSize: 13, color: '#334155', paddingHorizontal: 12 },
  fill: { flex: 1 },
});
