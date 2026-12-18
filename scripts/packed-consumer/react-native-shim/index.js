'use strict';
// Host-component stand-ins mirroring tests/helpers/react-native-test-shim.tsx.
const React = require('react');

const host = (name) => {
  const C = (props) => {
    const { children, ...rest } = props;
    return React.createElement(name, rest, children);
  };
  C.displayName = name;
  return C;
};

let dims = { width: 800, height: 900, scale: 1, fontScale: 1 };

module.exports = {
  View: host('RNView'),
  ScrollView: host('RNScrollView'),
  Text: host('RNText'),
  TextInput: (props) => React.createElement('RNTextInput', props),
  Switch: (props) => React.createElement('RNSwitch', props),
  Pressable: (props) => {
    const { children, style, ...rest } = props;
    const resolved = typeof style === 'function' ? style({ pressed: false }) : style;
    return React.createElement('RNPressable', { ...rest, style: resolved }, children);
  },
  Platform: { OS: 'android', Version: 34, select: (s) => s.android ?? s.default },
  StyleSheet: { create: (s) => s, flatten: (s) => s },
  useWindowDimensions: () => dims,
  __setWindowDimensions: (width, height) => {
    dims = { width, height, scale: 1, fontScale: 1 };
  },
};
