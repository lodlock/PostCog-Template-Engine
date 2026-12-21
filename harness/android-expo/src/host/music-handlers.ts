// Application handlers for the music-studio template's actions. Generation is not simulated: the
// harness only needs to show whether the action was dispatched.
import type React from 'react';
import type { ActionHandler } from '@postcog/core';
import { musicStudioUi } from '../fixtures';
import { initialStateOf, type HarnessState } from './common';

const acknowledge: ActionHandler = () => undefined;

export function musicHandlers(setState: React.Dispatch<React.SetStateAction<HarnessState>>): Record<string, ActionHandler> {
  return {
    'music.generate': acknowledge,
    'music.selectReferenceAudio': acknowledge,
    'music.applyPreset': acknowledge,
    'settings.resetAppearance': acknowledge,
    'music.resetForm': () => setState(initialStateOf(musicStudioUi)),
  };
}
