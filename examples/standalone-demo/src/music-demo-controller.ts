import React from 'react';
import {
  ActionRegistry,
  AppStateMap,
  createActionRegistry,
  DispatchedActionRequest,
} from '@postcog/core';
import {
  ComponentRegistry,
  createDefaultComponentRegistry,
  PteComponentProps,
} from '@postcog/components-react-native';
import { PostCogUiDefinition } from '@postcog/schemas';
import { Text, View } from 'react-native';

export interface MusicActionLogEntry {
  id: number;
  actionId: string;
  mode: 'standalone' | 'hosted';
  profileId: string;
  summary: string;
  timestamp: string;
}

export function createInitialMusicState(ui?: PostCogUiDefinition): AppStateMap {
  return {
    selectedModel: 'yue2-compact-q4',
    instrumentalOnly: false,
    lyrics: '',
    musicalStyle: 'Warm analog synthwave, 110 BPM',
    referenceAudioLabel: 'None selected',
    temperature: 0.8,
    durationSeconds: 30,
    seed: 42,
    statusMessage: 'Ready to compose (offline mock mode).',
    statusTone: 'idle',
    ...(ui?.defaults?.stateDefaults ?? {}),
  };
}

export const MusicWaveformPreview: React.FC<PteComponentProps> = ({ node, theme, callbacks }) => {
  const tone = String(callbacks.state.statusTone ?? 'idle');
  const bars =
    tone === 'success'
      ? [30, 68, 92, 54, 84, 72, 40, 88, 60, 36]
      : [18, 28, 22, 34, 24, 30, 20, 26, 18, 22];

  return React.createElement(
    View,
    {
      testID: `music-waveform-${node.spec.id}`,
      accessibilityRole: 'summary',
      accessibilityLabel: node.spec.props?.label ?? 'Mock output waveform',
      style: {
        backgroundColor: theme.colors.surfaceMuted,
        borderColor: theme.colors.border,
        borderWidth: theme.borders.widths.thin,
        borderRadius: theme.borders.radii.md,
        padding: theme.spacing.md,
        gap: theme.spacing.sm,
      },
    },
    React.createElement(
      Text,
      {
        style: {
          color: theme.colors.textSecondary,
          fontFamily: theme.typography.fontFamilySans,
          fontSize: theme.typography.sizes.xs,
          fontWeight: theme.typography.weights.semibold,
        },
      },
      `${node.spec.props?.label ?? 'Mock Output Waveform'} (Custom Component: ${node.spec.type})`
    ),
    React.createElement(
      View,
      {
        style: {
          flexDirection: 'row',
          alignItems: 'flex-end',
          height: 40,
          gap: 4,
        },
      },
      ...bars.map((pct, index) =>
        React.createElement(View, {
          key: index,
          style: {
            flex: 1,
            height: Math.max(6, Math.round((pct / 100) * 36)),
            borderRadius: theme.borders.radii.sm,
            backgroundColor: tone === 'success' ? theme.colors.success : theme.colors.accent,
          },
        })
      )
    )
  );
};

export function createMusicComponentRegistry(includeWaveform = true): ComponentRegistry {
  const registry = createDefaultComponentRegistry();
  if (includeWaveform) {
    registry.register('music:waveform-preview', MusicWaveformPreview);
  }
  return registry;
}

export function createMusicDemoActionRegistry(handlers: {
  getState: () => AppStateMap;
  setState: (updater: (prev: AppStateMap) => AppStateMap) => void;
  onResetAppearance?: () => void;
  onNavigateScreen?: (screenId: string) => void;
  onLogAction?: (request: DispatchedActionRequest, summary: string) => void;
}): ActionRegistry {
  return createActionRegistry({
    'music.generate': (request) => {
      const style = String(request.state.musicalStyle ?? '');
      const model = String(request.state.selectedModel ?? 'yue2-compact-q4');
      const duration = Number(request.state.durationSeconds ?? 30);
      const instrumental = Boolean(request.state.instrumentalOnly);
      const summary = `Mock generated ${duration}s ${instrumental ? 'instrumental' : 'vocal'} track using ${model} ("${style.slice(0, 36)}")`;
      handlers.setState((prev) => ({
        ...prev,
        statusTone: 'success',
        statusMessage: summary,
      }));
      handlers.onLogAction?.(request, summary);
      return { ok: true, summary };
    },
    'music.selectReferenceAudio': (request) => {
      const nextClip = 'reference-melody-110bpm.wav (mock)';
      handlers.setState((prev) => ({
        ...prev,
        referenceAudioLabel: nextClip,
        statusTone: 'idle',
        statusMessage: `Attached mock reference clip: ${nextClip}`,
      }));
      handlers.onLogAction?.(request, `Selected ${nextClip}`);
      return { ok: true, clip: nextClip };
    },
    'music.resetForm': (request) => {
      handlers.setState(() => createInitialMusicState());
      handlers.onLogAction?.(request, 'Reset music form to defaults');
      return { ok: true };
    },
    'music.applyPreset': (request) => {
      const presetStyle = String(request.staticParams.presetStyle ?? 'Custom preset');
      const instrumentalOnly = Boolean(request.staticParams.instrumentalOnly);
      handlers.setState((prev) => ({
        ...prev,
        musicalStyle: presetStyle,
        instrumentalOnly,
        statusTone: 'idle',
        statusMessage: `Applied preset "${presetStyle}"`,
      }));
      handlers.onNavigateScreen?.('screen.compose');
      handlers.onLogAction?.(request, `Applied preset: ${presetStyle}`);
      return { ok: true, presetStyle };
    },
    'settings.resetAppearance': (request) => {
      handlers.onResetAppearance?.();
      handlers.setState((prev) => ({
        ...prev,
        statusTone: 'idle',
        statusMessage: 'Appearance customization reset to defaults.',
      }));
      handlers.onLogAction?.(request, 'Reset appearance customization');
      return { ok: true };
    },
  });
}
