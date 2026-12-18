// Screen 3: a newer-minor definition with a degraded required control (plan §4.1.3).
import React from 'react';
import { Text, View } from 'react-native';
import { createStandaloneHostContext, validateUiDefinition } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import { newerMinorDefinition } from '../measurement/definitions';
import { styles, useLog } from '../host/common';
import type { JsonPrimitive } from '@postcog/schemas';

export function DegradedScreen() {
  const validated = React.useMemo(() => validateUiDefinition(newerMinorDefinition()), []);
  const [state, setState] = React.useState<Record<string, JsonPrimitive | JsonPrimitive[]>>({});
  const { log } = useLog('degraded');
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.degraded' }), []);
  if (!validated.valid || !validated.value) {
    return <Text style={styles.note}>Validation failed: {validated.diagnostics.map((d) => d.code).join(', ')}</Text>;
  }
  return (
    <View style={styles.fill}>
      <Text style={styles.note}>Diagnostics: {validated.diagnostics.map((d) => d.code).join(', ') || 'none'}</Text>
      <PteRenderer
        ui={validated.value}
        hostContext={hostContext}
        state={state}
        onStateChange={(k, v) => setState((p) => ({ ...p, [k]: v }))}
        onDispatchAction={() => {}}
        onComponentError={(error, info) => log(`component error in ${info.nodeId} (${info.componentType})`)}
      />
    </View>
  );
}
