// Narrow widths without changing global display settings (proposal §3C.2): the renderer is
// placed in a container of 320 or 360 dp. `wm size` / `wm density` are global and not used.
// Note: PTE's responsive rules read the window width; this screen checks overflow and wrapping
// of the content at the constrained width, and rotation covers the window-width breakpoints.
import React from 'react';
import { Text, View } from 'react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { musicStudioUi } from '../fixtures';
import { Button, styles, useContentInsets, useHarnessState } from '../host/common';
import { MenuRow, ScreenMenu } from '../host/menu';

export function NarrowWidthScreen() {
  const { state, onStateChange } = useHarnessState(musicStudioUi);
  const contentInsets = useContentInsets();
  const [width, setWidth] = React.useState<320 | 360>(320);
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.narrow' }), []);
  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <MenuRow>
          <Button label="320 dp" selected={width === 320} onPress={() => setWidth(320)} />
          <Button label="360 dp" selected={width === 360} onPress={() => setWidth(360)} />
        </MenuRow>
        <Text style={styles.note}>Container width {width} dp; look for clipped or overflowing content.</Text>
      </ScreenMenu>
      <View style={{ width, flex: 1, borderWidth: 1, borderColor: '#F97316' }}>
        <PteRenderer
          ui={musicStudioUi}
          hostContext={hostContext}
          state={state}
          contentInsets={contentInsets}
          onStateChange={onStateChange}
          onDispatchAction={() => {}}
        />
      </View>
    </View>
  );
}
