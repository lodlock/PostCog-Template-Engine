// Functional checks the shipped template cannot show (S1 finding H-2): validation with hidden
// fields, confirmation, a sensitive field, the unavailable state and the error boundary.
import React from 'react';
import { View } from 'react-native';
import { createDefaultComponentRegistry } from '@postcog/components-react-native';
import { createStandaloneHostContext } from '@postcog/core';
import { PteRenderer } from '@postcog/renderer-react-native';
import type { PostCogUiDefinition } from '@postcog/schemas';
import { checksDefinition, THROWING_TYPE, throwingDefinition, unavailableDefinition } from '../measurement/definitions';
import { Button, MenuLog, styles, useContentInsets, useHarnessState, useLog } from '../host/common';
import { confirmWithAlert, ErrorSummary, useHostActions } from '../host/dispatch';
import { MenuRow, ScreenMenu } from '../host/menu';

const FIXTURES = {
  form: { label: 'Form', ui: checksDefinition() },
  unavailable: { label: 'Unavailable', ui: unavailableDefinition() },
  error: { label: 'Error boundary', ui: throwingDefinition() },
};
type FixtureKey = keyof typeof FIXTURES;

function ThrowingComponent(): React.ReactElement {
  throw new Error('harness: deliberate render failure');
}
const registry = createDefaultComponentRegistry();
registry.register(THROWING_TYPE, ThrowingComponent);

const HANDLERS = {
  'harness.submit': () => undefined,
  'harness.delete': () => undefined,
  'harness.publish': () => undefined,
};

export function ChecksScreen() {
  const [fixture, setFixture] = React.useState<FixtureKey>('form');
  const [useHostDialog, setUseHostDialog] = React.useState(false);
  const { lines, log } = useLog('checks');
  return (
    <View style={styles.fill}>
      <ScreenMenu>
        <MenuRow>
          {(Object.keys(FIXTURES) as FixtureKey[]).map((key) => (
            <Button key={key} testID={`checks-${key}`} label={FIXTURES[key].label} selected={key === fixture} onPress={() => setFixture(key)} />
          ))}
          <Button
            testID="checks-confirm-mode"
            label={useHostDialog ? 'Confirm: host dialog' : 'Confirm: inline'}
            onPress={() => setUseHostDialog((v) => !v)}
          />
        </MenuRow>
        <MenuLog lines={lines} testID="checks-log" />
      </ScreenMenu>
      <ChecksModule key={fixture} ui={FIXTURES[fixture].ui} useHostDialog={useHostDialog} log={log} />
    </View>
  );
}

function ChecksModule({ ui, useHostDialog, log }: { ui: PostCogUiDefinition; useHostDialog: boolean; log: (line: string) => void }) {
  const { state, onStateChange } = useHarnessState(ui);
  const contentInsets = useContentInsets();
  const hostContext = React.useMemo(() => createStandaloneHostContext({ profileId: 'harness.checks' }), []);
  const { errors, rendererProps } = useHostActions({ ui, hostContext, state, onStateChange, handlers: HANDLERS, log });
  return (
    <View style={styles.fill}>
      <ErrorSummary errors={errors} />
      <PteRenderer
        ui={ui}
        hostContext={hostContext}
        componentRegistry={registry}
        contentInsets={contentInsets}
        state={state}
        onConfirmAction={useHostDialog ? confirmWithAlert : undefined}
        onComponentError={(_error, info) => log(`component error in ${info.nodeId} (${info.componentType})`)}
        {...rendererProps}
      />
    </View>
  );
}
