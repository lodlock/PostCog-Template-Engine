// Native-module stand-ins for running the harness app under Vitest (vitest.harness.config.ts).
// They extend the React Native shim with the host-only APIs the harness uses. Layout, real focus
// and the real keyboard are physical-device checks.
import React from 'react';

export * from './react-native-test-shim';

type Listener = () => unknown;
const backListeners: Listener[] = [];
const keyboardListeners = new Map<string, Set<Listener>>();

export const BackHandler = {
  addEventListener: (_event: string, listener: Listener) => {
    backListeners.push(listener);
    return { remove: () => void backListeners.splice(backListeners.indexOf(listener), 1) };
  },
};
/** Like React Native: newest listener first, until one returns true. */
export const pressTestBack = (): boolean => [...backListeners].reverse().some((l) => l() === true);
export const testBackListenerCount = (): number => backListeners.length;

export const Keyboard = {
  addListener: (event: string, listener: Listener) => {
    const set = keyboardListeners.get(event) ?? new Set();
    set.add(listener);
    keyboardListeners.set(event, set);
    return { remove: () => void set.delete(listener) };
  },
};
export const emitTestKeyboard = (event: string): void => [...(keyboardListeners.get(event) ?? [])].forEach((l) => l());

export interface TestAlert {
  title: string;
  buttons: Array<{ text?: string; onPress?: () => void }>;
  options?: { onDismiss?: () => void };
}
export const testAlerts: TestAlert[] = [];
export const Alert = {
  alert: (title: string, _message?: string, buttons: TestAlert['buttons'] = [], options?: TestAlert['options']) =>
    void testAlerts.push({ title, buttons, options }),
};

const host = (name: string): React.FC<Record<string, unknown>> => ({ children, ...props }) =>
  React.createElement(name, props, children as React.ReactNode);
export const KeyboardAvoidingView = host('RNKeyboardAvoidingView');
export const StatusBar = host('RNStatusBar');

// react-native-safe-area-context
export const SafeAreaProvider = host('RNSafeAreaProvider');
export const SafeAreaView = host('RNSafeAreaView');
export const useSafeAreaInsets = () => ({ top: 40, right: 0, bottom: 24, left: 0 });

// expo-sqlite (the Persistence screen is not opened by these tests)
export const openDatabaseSync = (): never => {
  throw new Error('expo-sqlite is not available in tests');
};
