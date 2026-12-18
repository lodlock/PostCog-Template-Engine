import React, { useState } from 'react';
import { Pressable, Switch, Text, TextInput, View } from 'react-native';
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
  const label = node.spec.props?.label ?? node.resolvedText ?? node.spec.id;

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
      accessibilityLabel={node.spec.accessibility?.label ?? label}
      accessibilityHint={node.spec.accessibility?.hint}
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
  const rawVal = callbacks.state[stateKey];
  const stringVal = rawVal === undefined || rawVal === null ? '' : String(rawVal);
  const errorMsg = callbacks.fieldErrors[stateKey];
  const disabled = !node.enabled;
  const label = node.spec.props?.label ?? stateKey;
  const rows = node.spec.props?.rows ?? (multiline ? 4 : 1);

  return (
    <View testID={`pte-field-${node.spec.id}`} style={{ marginBottom: theme.spacing.xs }}>
      <Text style={buildLabelTextStyle(theme)}>
        {label}
        {field?.required ? ' *' : ''}
      </Text>
      <TextInput
        testID={`pte-input-${node.spec.id}`}
        value={stringVal}
        editable={!disabled}
        multiline={multiline}
        numberOfLines={multiline ? rows : 1}
        keyboardType={numeric ? 'numeric' : 'default'}
        placeholder={node.spec.props?.placeholder}
        placeholderTextColor={theme.colors.textMuted}
        accessibilityLabel={node.spec.accessibility?.label ?? label}
        accessibilityHint={node.spec.accessibility?.hint}
        accessibilityState={{ disabled }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(nextText) => {
          if (numeric) {
            if (nextText.trim() === '') {
              callbacks.onStateChange(stateKey, '');
              return;
            }
            const parsed = Number(nextText);
            callbacks.onStateChange(stateKey, Number.isFinite(parsed) ? parsed : nextText);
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
      ) : node.spec.props?.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.spec.props.helperText}</Text>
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
  const checked = Boolean(callbacks.state[stateKey]);
  const disabled = !node.enabled;
  const label = node.spec.props?.label ?? stateKey;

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
        {node.spec.props?.helperText ? (
          <Text style={buildHelperTextStyle(theme, false)}>{node.spec.props.helperText}</Text>
        ) : null}
      </View>
      <Switch
        testID={`pte-switch-${node.spec.id}`}
        value={checked}
        disabled={disabled}
        accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'switch')}
        accessibilityLabel={node.spec.accessibility?.label ?? label}
        accessibilityHint={node.spec.accessibility?.hint}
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
  const options = field?.options ?? [];
  const selectedValue = String(callbacks.state[stateKey] ?? '');
  const disabled = !node.enabled;
  const errorMsg = callbacks.fieldErrors[stateKey];
  const label = node.spec.props?.label ?? stateKey;

  return (
    <View testID={`pte-select-${node.spec.id}`} style={{ marginBottom: theme.spacing.xs }}>
      <Text style={buildLabelTextStyle(theme)}>
        {label}
        {field?.required ? ' *' : ''}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={node.spec.accessibility?.label ?? label}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: theme.spacing.xs,
        }}
      >
        {options.map((option) => {
          const isSelected = selectedValue === option.value;
          return (
            <Pressable
              key={option.value}
              testID={`pte-select-opt-${node.spec.id}-${option.value}`}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: isSelected, disabled }}
              onPress={() => {
                if (!disabled) {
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
      ) : node.spec.props?.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.spec.props.helperText}</Text>
      ) : null}
    </View>
  );
};

export const PteSlider: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const minTouch = resolveMinTouchTarget(theme);
  const field = node.spec.field;
  const stateKey = field?.stateKey ?? node.spec.id;
  const min = field?.min ?? 0;
  const max = field?.max ?? 1;
  const step = field?.step ?? 0.1;
  const raw = callbacks.state[stateKey];
  const current = typeof raw === 'number' && Number.isFinite(raw) ? raw : min;
  const disabled = !node.enabled;
  const label = node.spec.props?.label ?? stateKey;
  const unit = node.spec.props?.unit ?? '';

  const clampStep = (next: number): number => {
    const clamped = Math.min(max, Math.max(min, next));
    return Number(clamped.toFixed(4));
  };

  return (
    <View
      testID={`pte-slider-${node.spec.id}`}
      accessibilityRole={mapAccessibilityRole(node.spec.accessibility?.role, 'adjustable')}
      accessibilityLabel={node.spec.accessibility?.label ?? label}
      accessibilityValue={{ min, max, now: current }}
      style={{ marginBottom: theme.spacing.xs }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={buildLabelTextStyle(theme)}>{label}</Text>
        <Text
          style={{
            color: theme.colors.accent,
            fontFamily: theme.typography.fontFamilyMono,
            fontSize: theme.typography.sizes.sm,
            fontWeight: theme.typography.weights.semibold,
          }}
        >
          {current}
          {unit}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Pressable
          testID={`pte-slider-dec-${node.spec.id}`}
          disabled={disabled || current <= min}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          onPress={() => callbacks.onStateChange(stateKey, clampStep(current - step))}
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
          style={{
            flex: 1,
            height: 8,
            borderRadius: theme.borders.radii.pill,
            backgroundColor: theme.colors.surfaceMuted,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              width: `${Math.min(100, Math.max(0, ((current - min) / (max - min || 1)) * 100))}%`,
              height: '100%',
              backgroundColor: disabled ? theme.colors.disabledText : theme.colors.accent,
            }}
          />
        </View>

        <Pressable
          testID={`pte-slider-inc-${node.spec.id}`}
          disabled={disabled || current >= max}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          onPress={() => callbacks.onStateChange(stateKey, clampStep(current + step))}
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
      {node.spec.props?.helperText ? (
        <Text style={buildHelperTextStyle(theme, false)}>{node.spec.props.helperText}</Text>
      ) : null}
    </View>
  );
};
