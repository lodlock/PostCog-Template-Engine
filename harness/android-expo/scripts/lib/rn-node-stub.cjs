'use strict';
// Minimal host-component stand-in for `react-native`, used only by smoke-compiled.cjs to execute
// the compiled PTE packages under Node. It mirrors tests/helpers/react-native-test-shim.tsx.
const React = require('react');

const host = (name) => {
  const C = ({ children, ...props }) => React.createElement(name, props, children);
  C.displayName = name;
  return C;
};

const I18nManager = {
  isRTL: false,
  doLeftAndRightSwapInRTL: true,
  allowRTL() {},
  forceRTL() {},
  swapLeftAndRightInRTL() {},
};

module.exports = {
  __isPteNodeStub: true,
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  Platform: { OS: 'android', Version: 36, select: (s) => (s.android !== undefined ? s.android : s.default) },
  StyleSheet: { create: (s) => s, flatten: (s) => s },
  useWindowDimensions: () => ({ width: 400, height: 900, scale: 1, fontScale: 1 }),
  View: host('RNView'),
  ScrollView: host('RNScrollView'),
  Text: host('RNText'),
  TextInput: (props) => React.createElement('RNTextInput', props),
  Switch: (props) => React.createElement('RNSwitch', props),
  Pressable: ({ children, style, ...props }) =>
    React.createElement('RNPressable', { ...props, style: typeof style === 'function' ? style({ pressed: false }) : style }, children),
  I18nManager,
};
