// Screen 3: a newer-minor definition with a degraded required control (plan §4.1.3).
import React from 'react';
import { Text, View } from 'react-native';
import { createStandaloneHostContext, validateUiDefinition } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import type { PostCogUiDefinition } from '@postcog/schemas';
import { newerMinorDefinition } from '../measurement/definitions';
import { styles, useContentInsets, useHarnessState, useLog } from '../host/common';
import { useHostActions } from '../host/dispatch';
import { ScreenMenu } from '../host/menu';

const HANDLERS = { 'harness.run': () => undefined };

export function DegradedScreen() {
  const validated = React.useMemo(() => validateUiDefinition(newerMinorDefinition()), []);
  const codes = validated.diagnostics.map((d) => d.code).join(', ');
  if (!validated.valid || !validated.value) return <Text style={styles.note}>Validation failed: {codes}</Text>;
  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <Text style={styles.note}>Diagnostics: {codes || 'none'}</Text>
      </ScreenMenu>
      <DegradedModule ui={validated.value} />
    </View>
  );
}

function DegradedModule({ ui }: { ui: PostCogUiDefinition }) {
  const { state, onStateChange } = useHarnessState(ui);
  const { log } = useLog('degraded');
  const contentInsets = useContentInsets();
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.degraded' }), []);
  const { rendererProps } = useHostActions({ ui, hostContext, state, onStateChange, handlers: HANDLERS, log });
  return (
    <PteRenderer
      ui={ui}
      hostContext={hostContext}
      state={state}
      contentInsets={contentInsets}
      onComponentError={(_error, info) => log(`component error in ${info.nodeId} (${info.componentType})`)}
      {...rendererProps}
    />
  );
}
