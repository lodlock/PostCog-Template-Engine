// Screen 1: the music-studio template, standalone, with the PTE shell (plan §4.1.1).
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { musicStudioUi, musicStudioUserCustomization, themeCatalog } from '../fixtures';
import { useHarnessState } from '../host/common';

export function StandaloneScreen() {
  const { state, onStateChange } = useHarnessState(musicStudioUi);
  const insets = useSafeAreaInsets();
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.standalone' }), []);
  return (
    <PteRenderer
      ui={musicStudioUi}
      hostContext={hostContext}
      themeCatalog={themeCatalog}
      userCustomization={{ ...musicStudioUserCustomization, profileId: 'harness.standalone' }}
      state={state}
      contentInsets={{ bottom: insets.bottom }}
      onStateChange={onStateChange}
      onDispatchAction={(binding, source) => {
        // eslint-disable-next-line no-console
        console.log(`PTE_HARNESS standalone dispatch ${binding.actionId} from ${source}`);
      }}
    />
  );
}
