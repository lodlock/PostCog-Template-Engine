import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  GestureResponderEvent,
  I18nManager,
  LayoutChangeEvent,
  Platform,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  decideAxis,
  fractionOfValue,
  quantize,
  SLIDER_TAP_SLOP,
  SliderAxis,
  valueFromX,
} from '../slider-gesture';
import {
  buildHelperTextStyle,
  buildLabelTextStyle,
  mapAccessibilityRole,
  resolveMinTouchTarget,
} from '../style-helpers';
import { PteComponentProps } from '../types';

export const PteButton: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const [focused, setFocused] = useState(false);
  const minTouch = resolveMinTouchTarget(theme);
  const btnTokens = theme.components.button;
  const variant = node.spec.props?.variant ?? 'primary';
  const disabled = !node.enabled;
  const label = node.text.label ?? node.resolvedText ?? node.spec.id;

  const palette = (() => {
    if (disabled) {
      return {
        bg: theme.colors.disabledSurface,
        fg: theme.colors.disabledText,
        border: theme.colors.disabledBorder,
      };
    }
    switch (variant) {
      case 'danger':
        return { bg: theme.colors.danger, fg: theme.colors.textOnAccent, border: theme.colors.danger };
      case 'secondary':
        return { bg: theme.colors.surfaceMuted, fg: theme.colors.textPrimary, border: theme.colors.borderStrong };
      case 'ghost':
        return { bg: 'transparent', fg: theme.colors.accent, border: theme.colors.border };
      default:
        return { bg: theme.colors.accent, fg: theme.colors.textOnAccent, border: theme.colors.accent };
    }
  })();

  return (
    <Pressable
      testID={`pte-button-${node.spec.id}`}
      disabled={disabled}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'button')}
      accessibilityLabel={node.text.accessibilityLabel ?? label}
      accessibilityHint={node.text.accessibilityHint}
      accessibilityState={{ disabled }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled && node.spec.action) {
          callbacks.onDispatchAction(node.spec.action, node.spec.id);
        }
      }}
      style={({ pressed }) => ({
        minHeight: minTouch,
        paddingHorizontal: theme.spacing[btnTokens.paddingKey ?? 'md'],
        paddingVertical: theme.spacing.sm,
        backgroundColor: palette.bg,
        borderColor: focused ? theme.colors.focus : palette.border,
        borderWidth: focused
          ? theme.states.focusRingWidth
          : theme.borders.widths[btnTokens.borderWidthKey ?? 'thin'],
        borderRadius: theme.borders.radii[btnTokens.radiusKey ?? 'md'],
        opacity: disabled
          ? theme.states.disabledOpacity
          : pressed
            ? theme.states.pressedOpacity
            : 1,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      <Text
        style={{
          color: palette.fg,
          fontFamily: theme.typography.fontFamilySans,
          fontSize: theme.typography.sizes.sm,
          lineHeight: theme.typography.lineHeights.sm,
          fontWeight: theme.typography.weights.semibold,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
};

interface SharedInputProps extends PteComponentProps {
  multiline?: boolean;
  numeric?: boolean;
}

/** A complete number: "-1", "0.5", ".5", "2.", "1e3". Intermediate text like "-" or "1e" is not. */
const NUMBER_TEXT = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

function numericValueOf(text: string): number | undefined {
  if (!NUMBER_TEXT.test(text.trim())) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const PteTextInputBase: React.FC<SharedInputProps> = ({
  node,
  theme,
  callbacks,
  multiline = false,
  numeric = false,
}) => {
  const [focused, setFocused] = useState(false);
  const minTouch = resolveMinTouchTarget(theme);
  const inputTokens = theme.components.input;
  const field = node.spec.field;
  const stateKey = field?.stateKey ?? node.spec.id;
  // Render from the resolved node, not from global state, so unrelated changes skip this node.
  const rawVal = node.boundValue;
  const stringVal = rawVal === undefined || rawVal === null ? '' : String(rawVal);
  // Numeric draft text (PTE-AUD-005): what the user typed, kept while it represents the value.
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => {
    if (draft === null) return;
    const draftValue = numericValueOf(draft);
    const matches =
      draftValue !== undefined ? draftValue === rawVal : draft === (rawVal ?? '') || (draft.trim() === '' && rawVal === '');
    if (!matches) setDraft(null);
  }, [rawVal, draft]);
  const errorMsg = callbacks.fieldErrors[stateKey];
  const disabled = !node.enabled;
  const label = node.text.label ?? stateKey;
  const rows = node.spec.props?.rows ?? (multiline ? 4 : 1);
  // PTE-AUD-008: sensitive values are masked and never auto-corrected or suggested.
  const sensitive = node.input?.sensitive === true || field?.sensitive === true;
  const required = node.input?.required ?? field?.required;

  return (
    <View testID={`pte-field-${node.spec.id}`} style={{ marginBottom: theme.spacing.xs }}>
      <Text style={buildLabelTextStyle(theme)}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <TextInput
        testID={`pte-input-${node.spec.id}`}
        value={numeric && draft !== null ? draft : stringVal}
        editable={!disabled && node.readOnly !== true}
        multiline={multiline && !sensitive}
        numberOfLines={multiline && !sensitive ? rows : 1}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        secureTextEntry={sensitive || undefined}
        autoCorrect={sensitive ? false : undefined}
        autoCapitalize={sensitive ? 'none' : undefined}
        autoComplete={sensitive ? 'off' : undefined}
        importantForAutofill={sensitive ? 'no' : undefined}
        placeholder={node.text.placeholder}
        placeholderTextColor={theme.colors.textMuted}
        accessibilityLabel={node.text.accessibilityLabel ?? label}
        accessibilityHint={node.text.accessibilityHint}
        accessibilityState={{ disabled }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(nextText) => {
          if (numeric) {
            setDraft(nextText);
            if (nextText.trim() === '') {
              callbacks.onStateChange(stateKey, '');
              return;
            }
            // Complete numbers are committed as numbers; intermediate text ("-", "1e") is
            // committed as text so validation reports it instead of submitting a stale value.
            const parsed = numericValueOf(nextText);
            callbacks.onStateChange(stateKey, parsed !== undefined ? parsed : nextText);
          } else {
            callbacks.onStateChange(stateKey, nextText);
          }
        }}
        style={{
          minHeight: multiline ? Math.max(minTouch * 2, rows * 22) : minTouch,
          backgroundColor: disabled ? theme.colors.disabledSurface : theme.colors.surface,
          color: disabled ? theme.colors.disabledText : theme.colors.textPrimary,
          borderColor: errorMsg
            ? theme.colors.danger
            : focused
              ? theme.colors.focus
              : theme.colors.border,
          borderWidth: focused || errorMsg
            ? theme.states.focusRingWidth
            : theme.borders.widths[inputTokens.borderWidthKey ?? 'thin'],
          borderRadius: theme.borders.radii[inputTokens.radiusKey ?? 'md'],
          paddingHorizontal: theme.spacing[inputTokens.paddingKey ?? 'md'],
          paddingVertical: theme.spacing.sm,
          fontFamily: theme.typography.fontFamilySans,
          fontSize: theme.typography.sizes.sm,
          lineHeight: theme.typography.lineHeights.sm,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      {errorMsg ? (
        <Text testID={`pte-error-${node.spec.id}`} accessibilityRole="alert" style={buildHelperTextStyle(theme, true)}>
          [!] {errorMsg}
        </Text>
      ) : node.text.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.text.helperText}</Text>
      ) : null}
    </View>
  );
};

export const PteTextInput: React.FC<PteComponentProps> = (props) => <PteTextInputBase {...props} />;
export const PteMultilineInput: React.FC<PteComponentProps> = (props) => (
  <PteTextInputBase {...props} multiline />
);
export const PteNumericInput: React.FC<PteComponentProps> = (props) => (
  <PteTextInputBase {...props} numeric />
);

export const PteToggle: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const minTouch = resolveMinTouchTarget(theme);
  const stateKey = node.spec.field?.stateKey ?? node.spec.id;
  const checked = node.boundValue === true;
  const disabled = !node.enabled;
  const label = node.text.label ?? stateKey;

  return (
    <View
      testID={`pte-toggle-${node.spec.id}`}
      style={{
        minHeight: minTouch,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: theme.spacing.xs,
        gap: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            color: disabled ? theme.colors.disabledText : theme.colors.textPrimary,
            fontFamily: theme.typography.fontFamilySans,
            fontSize: theme.typography.sizes.sm,
            lineHeight: theme.typography.lineHeights.sm,
            fontWeight: theme.typography.weights.medium,
          }}
        >
          {label}
        </Text>
        {node.text.helperText ? (
          <Text style={buildHelperTextStyle(theme, false)}>{node.text.helperText}</Text>
        ) : null}
      </View>
      <Switch
        testID={`pte-switch-${node.spec.id}`}
        value={checked}
        disabled={disabled || node.readOnly === true}
        accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'switch')}
        accessibilityLabel={node.text.accessibilityLabel ?? label}
        accessibilityHint={node.text.accessibilityHint}
        accessibilityState={{ checked, disabled }}
        trackColor={{ false: theme.colors.borderStrong, true: theme.colors.accent }}
        thumbColor={theme.colors.surfaceElevated}
        onValueChange={(nextVal) => callbacks.onStateChange(stateKey, nextVal)}
      />
    </View>
  );
};

export const PteSelect: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const minTouch = resolveMinTouchTarget(theme);
  const field = node.spec.field;
  const stateKey = field?.stateKey ?? node.spec.id;
  const options = node.options ?? field?.options ?? [];
  const selectedValue = typeof node.boundValue === 'string' ? node.boundValue : '';
  const disabled = !node.enabled;
  const errorMsg = callbacks.fieldErrors[stateKey];
  const label = node.text.label ?? stateKey;
  const required = node.input?.required ?? field?.required;
  // Long option lists or long labels read better as a vertical list on narrow screens (PTE-AUD-027).
  const vertical = options.length > 4 || options.some((o) => o.label.length > 24);

  return (
    <View testID={`pte-select-${node.spec.id}`} style={{ marginBottom: theme.spacing.xs }}>
      <Text style={buildLabelTextStyle(theme)}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={node.text.accessibilityLabel ?? label}
        style={{
          flexDirection: vertical ? 'column' : 'row',
          flexWrap: vertical ? 'nowrap' : 'wrap',
          gap: theme.spacing.xs,
        }}
      >
        {options.map((option) => {
          const isSelected = selectedValue === option.value;
          return (
            <Pressable
              key={option.value}
              testID={`pte-select-opt-${node.spec.id}-${option.value}`}
              disabled={disabled || node.readOnly === true}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: isSelected, disabled }}
              onPress={() => {
                if (!disabled && node.readOnly !== true) {
                  callbacks.onStateChange(stateKey, option.value);
                }
              }}
              style={{
                minHeight: minTouch,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
                borderRadius: theme.borders.radii[theme.components.input.radiusKey ?? 'md'],
                borderWidth: isSelected ? theme.borders.widths.medium : theme.borders.widths.thin,
                borderColor: isSelected ? theme.colors.accent : theme.colors.border,
                backgroundColor: isSelected ? theme.colors.accentMuted : theme.colors.surface,
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: isSelected ? theme.colors.accent : theme.colors.textPrimary,
                  fontFamily: theme.typography.fontFamilySans,
                  fontSize: theme.typography.sizes.sm,
                  fontWeight: isSelected ? theme.typography.weights.semibold : theme.typography.weights.regular,
                }}
              >
                {isSelected ? `● ${option.label}` : `○ ${option.label}`}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {errorMsg ? (
        <Text testID={`pte-error-${node.spec.id}`} accessibilityRole="alert" style={buildHelperTextStyle(theme, true)}>
          [!] {errorMsg}
        </Text>
      ) : node.text.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.text.helperText}</Text>
      ) : null}
    </View>
  );
};

interface SliderTouch {
  /** The finger that started this touch; the end of another finger is not this touch's end. */
  identifier: string | number;
  /** Touch position relative to the track at touch start (`locationX`). */
  startX: number;
  startPageX: number;
  startPageY: number;
  /** Largest movement on either axis so far (dp). */
  maxMove: number;
  axis: SliderAxis;
  /** True once this slider became the responder (a horizontal drag). */
  granted: boolean;
}

/**
 * Slider with plus and minus buttons, TalkBack adjust actions and (Stage 3A) a drag gesture on
 * the track. Drag contract:
 * - a horizontal movement past SLIDER_AXIS_SLOP captures the gesture
 *   (`onMoveShouldSetResponderCapture`); `onResponderGrant` returns true so a native scroll
 *   view cannot take the gesture over; a vertical movement is never captured;
 * - while dragging, the quantized value is a local draft (shown and announced) and nothing is
 *   committed; release commits once through `onStateChange` when the value changed;
 * - termination (the system or another responder takes the touch) and a change to disabled or
 *   read-only discard the draft and commit nothing; the shown value returns to the bound value;
 * - on Android, losing window focus (notification shade, dialog, app switch) does the same: the
 *   system may keep delivering the held finger without a cancel, so its later release is ignored;
 * - a tap (movement at most SLIDER_TAP_SLOP, never captured) commits the tapped position;
 * - an external value change during a drag does not interrupt it: the draft stays and release
 *   commits the gesture's position; a cancelled drag shows the latest bound value.
 */
export const PteSlider: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const minTouch = resolveMinTouchTarget(theme);
  const field = node.spec.field;
  const stateKey = field?.stateKey ?? node.spec.id;
  const min = field?.min ?? 0;
  const max = field?.max ?? 1;
  const step = field?.step ?? 0.1;
  const raw = node.boundValue;
  const current = typeof raw === 'number' && Number.isFinite(raw) ? raw : min;
  const disabled = !node.enabled;
  const readOnly = node.readOnly === true;
  const inactive = disabled || readOnly;
  const label = node.text.label ?? stateKey;
  const unit = node.spec.props?.unit ?? '';

  const [draft, setDraft] = useState<number | undefined>(undefined);
  const touch = useRef<SliderTouch | null>(null);
  const trackWidth = useRef(0);
  // Event handlers read the latest values from here, so several events between renders agree.
  const live = useRef({ inactive, min, max, step, current, stateKey });
  live.current = { inactive, min, max, step, current, stateKey };

  // Disabling or making the control read-only aborts a gesture in progress.
  useEffect(() => {
    if (inactive) {
      touch.current = null;
      setDraft(undefined);
    }
  }, [inactive]);

  const shown = draft ?? current;
  const fraction = fractionOfValue(shown, min, max);

  const cancelGesture = (): void => {
    touch.current = null;
    setDraft(undefined);
  };
  // Android only: React Native emits `blur` when the window loses focus. The held finger may still
  // be delivered (S1 finding SL08), so the touch is dropped here and its release commits nothing.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = AppState.addEventListener('blur', () => {
      if (touch.current) cancelGesture();
    });
    return () => subscription.remove();
    // cancelGesture only uses a ref and a state setter, both stable.
  }, []);

  const commit = (value: number | undefined): void => {
    const l = live.current;
    if (value === undefined || l.inactive) return;
    if (value !== l.current) callbacks.onStateChange(l.stateKey, value);
  };
  const stepBy = (direction: 1 | -1): void => {
    const l = live.current;
    if (l.inactive) return;
    cancelGesture();
    commit(quantize(l.current + direction * l.step, l.min, l.max, l.step));
  };
  const valueAt = (x: number): number | undefined => {
    const l = live.current;
    return valueFromX(x, trackWidth.current, l.min, l.max, l.step, I18nManager.isRTL);
  };
  const dragX = (t: SliderTouch, event: GestureResponderEvent): number =>
    t.startX + (event.nativeEvent.pageX - t.startPageX);
  const shouldCapture = (event: GestureResponderEvent): boolean => {
    const t = touch.current;
    if (!t || live.current.inactive) return false;
    if (t.axis === 'undecided') {
      t.axis = decideAxis(event.nativeEvent.pageX - t.startPageX, event.nativeEvent.pageY - t.startPageY);
    }
    return t.axis === 'horizontal';
  };

  return (
    <View
      testID={`pte-slider-${node.spec.id}`}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'adjustable')}
      accessibilityLabel={node.text.accessibilityLabel ?? label}
      accessibilityValue={{ min, max, now: shown, text: `${shown}${unit}` }}
      accessibilityState={{ disabled }}
      // PTE-AUD-021: TalkBack swipe up/down adjusts the value. Read-only sliders offer no actions.
      accessibilityActions={readOnly ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event: { nativeEvent: { actionName: string } }) => {
        if (event.nativeEvent.actionName === 'increment') stepBy(1);
        if (event.nativeEvent.actionName === 'decrement') stepBy(-1);
      }}
      style={{ marginBottom: theme.spacing.xs }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={buildLabelTextStyle(theme)}>{label}</Text>
        <Text
          testID={`pte-slider-value-${node.spec.id}`}
          style={{
            color: theme.colors.accent,
            fontFamily: theme.typography.fontFamilyMono,
            fontSize: theme.typography.sizes.sm,
            fontWeight: theme.typography.weights.semibold,
          }}
        >
          {shown}
          {unit}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Pressable
          testID={`pte-slider-dec-${node.spec.id}`}
          disabled={inactive || current <= min}
          accessibilityRole="button"
          accessibilityLabel={callbacks.translate('pte.slider.decrease', 'Decrease {label}', { label })}
          onPress={() => stepBy(-1)}
          style={{
            minWidth: minTouch,
            minHeight: minTouch,
            borderRadius: theme.borders.radii.md,
            borderColor: theme.colors.border,
            borderWidth: theme.borders.widths.thin,
            backgroundColor: theme.colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: theme.colors.textPrimary, fontSize: theme.typography.sizes.md, fontWeight: '700' }}>
            -
          </Text>
        </Pressable>

        <View
          testID={`pte-slider-track-${node.spec.id}`}
          // The track's touch area is the full minimum touch height; the bar is drawn inside it.
          style={{ flex: 1, height: minTouch, justifyContent: 'center' }}
          onLayout={(event: LayoutChangeEvent) => {
            trackWidth.current = event.nativeEvent.layout.width;
          }}
          onTouchStart={(event: GestureResponderEvent) => {
            if (live.current.inactive) {
              touch.current = null;
              return;
            }
            const n = event.nativeEvent;
            touch.current = { identifier: n.identifier, startX: n.locationX, startPageX: n.pageX, startPageY: n.pageY, maxMove: 0, axis: 'undecided', granted: false };
          }}
          onTouchMove={(event: GestureResponderEvent) => {
            const t = touch.current;
            if (!t || t.granted) return;
            const dx = event.nativeEvent.pageX - t.startPageX;
            const dy = event.nativeEvent.pageY - t.startPageY;
            t.maxMove = Math.max(t.maxMove, Math.abs(dx), Math.abs(dy));
            if (t.axis === 'undecided') t.axis = decideAxis(dx, dy);
          }}
          onTouchEnd={(event: GestureResponderEvent) => {
            const t = touch.current;
            // A captured drag ends in onResponderRelease; a finger whose touch was cancelled is stale.
            if (!t || t.granted || event.nativeEvent.identifier !== t.identifier) return;
            touch.current = null;
            if (live.current.inactive || t.axis !== 'undecided' || t.maxMove > SLIDER_TAP_SLOP) return;
            commit(valueAt(t.startX));
          }}
          onTouchCancel={() => {
            if (touch.current && !touch.current.granted) touch.current = null;
          }}
          onStartShouldSetResponder={() => false}
          onMoveShouldSetResponderCapture={shouldCapture}
          onMoveShouldSetResponder={shouldCapture}
          onResponderGrant={(event: GestureResponderEvent) => {
            const t = touch.current;
            if (!t || live.current.inactive) return false;
            t.granted = true;
            setDraft(valueAt(dragX(t, event)));
            // Block the native responder (an Android ScrollView) for the rest of this drag.
            return true;
          }}
          onResponderMove={(event: GestureResponderEvent) => {
            const t = touch.current;
            if (!t || !t.granted) return;
            if (live.current.inactive) {
              cancelGesture();
              return;
            }
            const next = valueAt(dragX(t, event));
            if (next !== undefined) setDraft(next);
          }}
          onResponderRelease={(event: GestureResponderEvent) => {
            const t = touch.current;
            touch.current = null;
            setDraft(undefined);
            if (t && t.granted) commit(valueAt(dragX(t, event)));
          }}
          onResponderTerminationRequest={() => !(touch.current?.granted && !live.current.inactive)}
          onResponderTerminate={cancelGesture}
        >
          <View
            style={{
              height: 8,
              borderRadius: theme.borders.radii.pill,
              // The outline keeps the track visible where the background is surfaceMuted too (panels).
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              backgroundColor: theme.colors.surfaceMuted,
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            <View
              testID={`pte-slider-fill-${node.spec.id}`}
              style={{
                width: `${fraction * 100}%`,
                height: '100%',
                backgroundColor: inactive ? theme.colors.disabledText : theme.colors.accent,
              }}
            />
          </View>
          <View
            testID={`pte-slider-thumb-${node.spec.id}`}
            style={{
              position: 'absolute',
              start: `${fraction * 100}%`,
              marginStart: -10,
              width: 20,
              height: 20,
              borderRadius: theme.borders.radii.pill,
              backgroundColor: inactive ? theme.colors.disabledText : theme.colors.accent,
              pointerEvents: 'none',
            }}
          />
        </View>

        <Pressable
          testID={`pte-slider-inc-${node.spec.id}`}
          disabled={inactive || current >= max}
          accessibilityRole="button"
          accessibilityLabel={callbacks.translate('pte.slider.increase', 'Increase {label}', { label })}
          onPress={() => stepBy(1)}
          style={{
            minWidth: minTouch,
            minHeight: minTouch,
            borderRadius: theme.borders.radii.md,
            borderColor: theme.colors.border,
            borderWidth: theme.borders.widths.thin,
            backgroundColor: theme.colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: theme.colors.textPrimary, fontSize: theme.typography.sizes.md, fontWeight: '700' }}>
            +
          </Text>
        </Pressable>
      </View>
      {node.text.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.text.helperText}</Text>
      ) : null}
    </View>
  );
};
