// The host side of declarative actions: PTE's renderer reports an intent, and the host runs it
// through core dispatch (policy, capabilities, validation, confirmation) before any handler.
// Handlers belong to the application; this file only connects the two (S1 finding H-5).
import React from 'react';
import { Alert, Text, useWindowDimensions, View } from 'react-native';
import {
  createActionRegistry,
  createDispatchGuard,
  dispatchDeclarativeAction,
  type ActionHandler,
  type ConfirmationRequest,
  type FieldValidationError,
} from '@postcog/core';
import type { PteRendererProps } from '@postcog/renderer-react-native';
import type { JsonPrimitive } from '@postcog/schemas';
import { styles, useKeyboardVisible } from './common';

const NO_ERRORS: FieldValidationError[] = [];

export interface HostActionsOptions {
  ui: PteRendererProps['ui'];
  hostContext: PteRendererProps['hostContext'];
  state: PteRendererProps['state'];
  onStateChange: PteRendererProps['onStateChange'];
  /** Application handlers by action id. An action without a handler is refused by core. */
  handlers: Record<string, ActionHandler>;
  /** Receives ids and diagnostic codes only, never field values. */
  log: (line: string) => void;
}

export function useHostActions(options: HostActionsOptions) {
  const latest = React.useRef(options);
  latest.current = options;
  const guard = React.useRef(createDispatchGuard()).current;
  const [errors, setErrors] = React.useState<FieldValidationError[]>(NO_ERRORS);
  // Kept until the next dispatch, so a revealed field does not hide again while it is corrected.
  const [revealNodeIds, setRevealNodeIds] = React.useState<string[] | undefined>(undefined);

  const onDispatchAction = React.useCallback<PteRendererProps['onDispatchAction']>(
    async (binding, sourceNodeId, resolvedTree, meta) => {
      const { ui, hostContext, state, handlers, log } = latest.current;
      const result = await dispatchDeclarativeAction({
        ui,
        hostContext,
        resolvedTree,
        registry: createActionRegistry(handlers),
        binding,
        sourceNodeId,
        screenId: resolvedTree.activeScreenId,
        state,
        // Only the renderer's confirmation step sets this. Without it core fails closed.
        confirmed: meta.confirmed,
        getCurrentProfileId: () => latest.current.hostContext.profileId,
        guard,
        onHandlerError: () => log(`handler failed: ${binding.actionId}`),
      });
      const invalid = result.validationErrors ?? NO_ERRORS;
      setErrors(invalid);
      setRevealNodeIds(invalid.length > 0 ? [...new Set(invalid.flatMap((e) => e.recovery?.revealNodeIds ?? []))] : undefined);
      log(
        result.dispatched
          ? `dispatched ${binding.actionId} from ${sourceNodeId} confirmed=${String(meta.confirmed)}`
          : `refused ${binding.actionId} from ${sourceNodeId}: ${result.diagnostics.map((d) => d.code).join(', ')}` +
              (invalid.length > 0 ? ` [${invalid.map((e) => e.stateKey).join(', ')}]` : '')
      );
    },
    [guard]
  );

  /** Clears a field's error as soon as the user edits it; the next dispatch validates again. */
  const onStateChange = React.useCallback((key: string, value: JsonPrimitive | JsonPrimitive[]) => {
    setErrors((prev) => (prev.some((e) => e.stateKey === key) ? prev.filter((e) => e.stateKey !== key) : prev));
    latest.current.onStateChange(key, value);
  }, []);

  const fieldErrors = React.useMemo(() => {
    const out: Record<string, string> = {};
    for (const e of errors) out[e.stateKey] ??= e.message;
    return out;
  }, [errors]);

  return { errors, rendererProps: { fieldErrors, revealNodeIds, onDispatchAction, onStateChange } };
}

/** All validation errors in one place: some control types do not show their own error text. */
export function ErrorSummary(props: { errors: FieldValidationError[] }) {
  const { width, height } = useWindowDimensions();
  const keyboardVisible = useKeyboardVisible();
  // Landscape with the keyboard open leaves room for one field, which shows its own error.
  if (props.errors.length === 0 || (keyboardVisible && width > height)) return null;
  return (
    <View testID="host-validation-summary" accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorSummary}>
      {props.errors.slice(0, 3).map((e, i) => (
        <Text key={`${i}-${e.nodeId}`} style={styles.errorText}>
          {e.message}
        </Text>
      ))}
      {props.errors.length > 3 ? <Text style={styles.errorText}>and {props.errors.length - 3} more</Text> : null}
    </View>
  );
}

/** A native confirmation dialog; dismissing it (Back or tapping outside) is a refusal. */
export function confirmWithAlert(request: ConfirmationRequest): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      request.title,
      request.message,
      [
        { text: request.cancelLabel, style: 'cancel', onPress: () => resolve(false) },
        { text: request.confirmLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
