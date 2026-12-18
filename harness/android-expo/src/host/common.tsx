// Shared host-side pieces of the harness. The harness plays the HOST: keyboard avoidance,
// Android Back and outer navigation are implemented here, never inside PTE (PTE-AUD-010).
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {props.children}
    </ScrollView>
  );
}

export function LogView(props: { lines: string[]; testID?: string }) {
  return (
    <View testID={props.testID} style={styles.log}>
      {props.lines.slice(-12).map((line, i) => (
        <Text key={`${i}-${line}`} style={styles.logLine}>
          {line}
        </Text>
      ))}
    </View>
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
  log: { margin: 12, padding: 8, borderRadius: 8, backgroundColor: '#0F172A' },
  logLine: { color: '#E2E8F0', fontFamily: 'monospace', fontSize: 12 },
  heading: { fontSize: 17, fontWeight: '700', color: '#0F172A', paddingHorizontal: 12, paddingTop: 8 },
  note: { fontSize: 13, color: '#334155', paddingHorizontal: 12 },
  fill: { flex: 1 },
});
