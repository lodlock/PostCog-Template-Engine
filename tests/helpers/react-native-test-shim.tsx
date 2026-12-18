import React from 'react';

let currentWindowDimensions = {
  width: 800,
  height: 900,
  scale: 1,
  fontScale: 1,
};

export function setTestWindowDimensions(width: number, height: number): void {
  currentWindowDimensions = {
    width,
    height,
    scale: 1,
    fontScale: 1,
  };
}

export function useWindowDimensions(): {
  width: number;
  height: number;
  scale: number;
  fontScale: number;
} {
  return currentWindowDimensions;
}

export const Platform = {
  OS: 'android',
  Version: 34,
  select: <T,>(specifics: { android?: T; default?: T }): T | undefined =>
    specifics.android ?? specifics.default,
};

export const StyleSheet = {
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
  flatten: (style: unknown): unknown => style,
};

export const View: React.FC<Record<string, unknown>> = ({ children, ...props }) =>
  React.createElement('RNView', props, children as React.ReactNode);

export const ScrollView: React.FC<Record<string, unknown>> = ({ children, ...props }) =>
  React.createElement('RNScrollView', props, children as React.ReactNode);

export const Text: React.FC<Record<string, unknown>> = ({ children, ...props }) =>
  React.createElement('RNText', props, children as React.ReactNode);

export const TextInput: React.FC<Record<string, unknown>> = (props) =>
  React.createElement('RNTextInput', props);

export const Pressable: React.FC<Record<string, unknown>> = ({ children, style, ...props }) => {
  const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
  return React.createElement('RNPressable', { ...props, style: resolvedStyle }, children as React.ReactNode);
};

export const Switch: React.FC<Record<string, unknown>> = (props) =>
  React.createElement('RNSwitch', props);

/** Mirrors React Native's I18nManager constants; tests switch `isRTL` with setTestRTL. */
export const I18nManager = {
  isRTL: false,
  doLeftAndRightSwapInRTL: true,
  allowRTL: (_allow: boolean): void => {},
  forceRTL: (_force: boolean): void => {},
  swapLeftAndRightInRTL: (_swap: boolean): void => {},
};

export function setTestRTL(rtl: boolean): void {
  I18nManager.isRTL = rtl;
}
