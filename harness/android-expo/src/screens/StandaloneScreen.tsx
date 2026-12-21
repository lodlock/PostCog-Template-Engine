// Screen 1: the music-studio template, standalone, with the PTE shell (plan §4.1.1).
import React from 'react';
import { View } from 'react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { musicStudioUi, musicStudioUserCustomization, themeCatalog } from '../fixtures';
import { styles, useContentInsets, useHarnessState, useLog } from '../host/common';
import { ErrorSummary, useHostActions } from '../host/dispatch';
import { musicHandlers } from '../host/music-handlers';

const CUSTOMIZATION = { ...musicStudioUserCustomization, profileId: 'harness.standalone' };

export function StandaloneScreen() {
  const { state, setState, onStateChange } = useHarnessState(musicStudioUi);
  const contentInsets = useContentInsets();
  const { log } = useLog('standalone');
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.standalone' }), []);
  const handlers = React.useMemo(() => musicHandlers(setState), [setState]);
  const { errors, rendererProps } = useHostActions({ ui: musicStudioUi, hostContext, state, onStateChange, handlers, log });
  return (
    <View style={styles.fill}>
      <ErrorSummary errors={errors} />
      <PteRenderer
        ui={musicStudioUi}
        hostContext={hostContext}
        themeCatalog={themeCatalog}
        userCustomization={CUSTOMIZATION}
        state={state}
        contentInsets={contentInsets}
        {...rendererProps}
      />
    </View>
  );
}
