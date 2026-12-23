// Slider gesture screen (proposal §3C.6): sliders inside a vertically scrolling renderer, with
// every committed value logged. Physical checks: drag, steps, vertical scroll starting on a
// slider, horizontal drag while scrolling, cancellation by Back swipe or Home, RTL, TalkBack.
import React from 'react';
import { I18nManager, Text, View } from 'react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { sliderDefinition } from '../measurement/definitions';
import { MenuLog, styles, useContentInsets, useHarnessState, useLog } from '../host/common';
import { ScreenMenu } from '../host/menu';

const UI = sliderDefinition();

export function SliderScreen() {
  const { state, onStateChange } = useHarnessState(UI);
  const { lines, log } = useLog('slider');
  const contentInsets = useContentInsets();
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.slider' }), []);
  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <Text style={styles.note}>RTL: {String(I18nManager.isRTL)}. One commit is expected per completed drag or tap.</Text>
        <MenuLog lines={lines} testID="slider-log" />
      </ScreenMenu>
      <View style={styles.fill}>
        <PteRenderer
          ui={UI}
          hostContext={hostContext}
          state={state}
          contentInsets={contentInsets}
          onStateChange={(key, value) => {
            log(`commit ${key}=${JSON.stringify(value)} t=${Math.round(performance.now())}`);
            onStateChange(key, value);
          }}
          onDispatchAction={() => {}}
        />
      </View>
    </View>
  );
}
