import React, { useCallback, useMemo, useState } from 'react';
import {
  ActionBindingSpec,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
} from '@postcog/schemas';
import {
  AppStateMap,
  createStandaloneHostContext,
  dispatchDeclarativeAction,
  ResolvedPresentationTree,
} from '@postcog/core';
import { ComponentRegistry } from '@postcog/components-react-native';
import { PteRenderer, PteDispatchMeta } from '@postcog/renderer-react-native';
import {
  createInitialMusicState,
  createMusicComponentRegistry,
  createMusicDemoActionRegistry,
} from './music-demo-controller';

export interface StandaloneMusicAppProps {
  ui: PostCogUiDefinition;
  applicationTheme?: PostCogThemeDefinition;
  themeCatalog?: Record<string, PostCogThemeDefinition>;
  userCustomization?: PostCogUserCustomization;
  hostContextOverride?: PostCogHostContextData;
  componentRegistry?: ComponentRegistry;
  onResetAppearance?: () => void;
  onActionResult?: (result: {
    actionId: string;
    dispatched: boolean;
    message: string;
  }) => void;
}

export const StandaloneMusicApp: React.FC<StandaloneMusicAppProps> = ({
  ui,
  applicationTheme,
  themeCatalog,
  userCustomization,
  hostContextOverride,
  componentRegistry,
  onResetAppearance,
  onActionResult,
}) => {
  const [state, setState] = useState<AppStateMap>(() => createInitialMusicState(ui));
  const [activeScreenId, setActiveScreenId] = useState<string>(
    ui.defaults?.defaultScreenId ?? ui.screens[0]?.id ?? 'screen.compose'
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const hostContext = useMemo(
    () =>
      hostContextOverride ??
      createStandaloneHostContext({
        profileId: userCustomization?.profileId ?? 'default',
        appearance: 'light',
        capabilities: {
          'audio.referenceInput': { supported: true, authorized: true },
          'music.localModel': { supported: true, authorized: true },
        },
      }),
    [hostContextOverride, userCustomization?.profileId]
  );

  const registry = useMemo(
    () => componentRegistry ?? createMusicComponentRegistry(true),
    [componentRegistry]
  );

  const actionRegistry = useMemo(
    () =>
      createMusicDemoActionRegistry({
        getState: () => state,
        setState,
        onResetAppearance,
        onNavigateScreen: setActiveScreenId,
      }),
    [state, onResetAppearance]
  );

  const handleStateChange = useCallback((stateKey: string, value: JsonPrimitive | JsonPrimitive[]) => {
    setState((prev) => ({ ...prev, [stateKey]: value }));
    setFieldErrors((prev) => {
      if (!(stateKey in prev)) return prev;
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });
  }, []);

  const handleDispatchAction = useCallback(
    async (
      binding: ActionBindingSpec,
      sourceNodeId: string,
      resolvedTree: ResolvedPresentationTree,
      meta: PteDispatchMeta
    ) => {
      const outcome = await dispatchDeclarativeAction({
        ui,
        hostContext,
        resolvedTree,
        registry: actionRegistry,
        binding,
        sourceNodeId,
        screenId: resolvedTree.activeScreenId,
        state,
        // The renderer showed the confirmation step for actions that require one.
        confirmed: meta.confirmed,
      });

      if (!outcome.dispatched) {
        if (outcome.validationErrors && outcome.validationErrors.length > 0) {
          const nextErrors: Record<string, string> = {};
          for (const err of outcome.validationErrors) {
            nextErrors[err.stateKey] = err.message;
          }
          setFieldErrors(nextErrors);
        }
        onActionResult?.({
          actionId: binding.actionId,
          dispatched: false,
          message: outcome.diagnostics.map((d) => d.message).join('; '),
        });
        return;
      }

      setFieldErrors({});
      onActionResult?.({
        actionId: binding.actionId,
        dispatched: true,
        message: `Executed ${binding.actionId}`,
      });
    },
    [ui, hostContext, actionRegistry, state, onActionResult]
  );

  return (
    <PteRenderer
      ui={ui}
      hostContext={hostContext}
      applicationTheme={applicationTheme}
      themeCatalog={themeCatalog}
      userCustomization={userCustomization}
      state={state}
      activeScreenId={activeScreenId}
      fieldErrors={fieldErrors}
      componentRegistry={registry}
      onStateChange={handleStateChange}
      onDispatchAction={handleDispatchAction}
      onSelectScreen={setActiveScreenId}
    />
  );
};
