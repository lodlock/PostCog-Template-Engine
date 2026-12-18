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
  ActionRegistry,
  AppStateMap,
  createHostedContext,
  dispatchDeclarativeAction,
  ResolvedPresentationTree,
  resolveTheme,
} from '@postcog/core';
import { ComponentRegistry } from '@postcog/components-react-native';
import { PteRenderer, PteDispatchMeta } from '@postcog/renderer-react-native';
import {
  createInitialMusicState,
  createMusicComponentRegistry,
  createMusicDemoActionRegistry,
} from '@postcog/example-standalone-demo';
import { Pressable, Text, View } from 'react-native';

export interface HostedWorkspaceAppProps {
  moduleUi: PostCogUiDefinition;
  hostTitle?: string;
  hostTheme: PostCogThemeDefinition;
  moduleThemeOverride?: PostCogThemeDefinition;
  themeCatalog?: Record<string, PostCogThemeDefinition>;
  hostContextOverride?: PostCogHostContextData;
  userCustomization?: PostCogUserCustomization;
  componentRegistry?: ComponentRegistry;
  actionRegistryOverride?: ActionRegistry;
  onResetAppearance?: () => void;
  onActionResult?: (result: {
    actionId: string;
    dispatched: boolean;
    message: string;
  }) => void;
}

/**
 * Simulated host application (e.g., an orchestration shell) rendering the Music Studio module
 * inside its own outer chrome without duplicating the module's standalone toolbar.
 */
export const HostedWorkspaceApp: React.FC<HostedWorkspaceAppProps> = ({
  moduleUi,
  hostTitle = 'Host Orchestrator Shell',
  hostTheme,
  moduleThemeOverride,
  themeCatalog,
  hostContextOverride,
  userCustomization,
  componentRegistry,
  actionRegistryOverride,
  onResetAppearance,
  onActionResult,
}) => {
  const [state, setState] = useState<AppStateMap>(() => createInitialMusicState(moduleUi));
  const [activeScreenId, setActiveScreenId] = useState<string>(
    moduleUi.defaults?.defaultScreenId ?? moduleUi.screens[0]?.id ?? 'screen.compose'
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const hostContext = useMemo(
    () =>
      hostContextOverride ??
      createHostedContext({
        hostId: 'host.orchestrator',
        profileId: userCustomization?.profileId ?? 'profile.personal',
        appearance: hostTheme.defaultAppearance ?? 'dark',
        capabilities: {
          'audio.referenceInput': { supported: true, authorized: true },
          'music.localModel': { supported: true, authorized: true },
        },
        policy: {
          renderModuleShell: false,
          allowUserThemeCustomization: true,
          allowUserColorOverrides: true,
          allowUserDensityOverride: true,
          allowUserModeSwitch: true,
          allowUserFieldHiding: true,
          allowUserSectionReordering: true,
          moduleThemePolicy: {
            allowModuleThemeOverrides: false,
          },
        },
      }),
    [hostContextOverride, userCustomization?.profileId, hostTheme.defaultAppearance]
  );

  const hostResolvedTheme = useMemo(
    () =>
      resolveTheme({
        hostContext,
        hostTheme,
        moduleTheme: moduleThemeOverride,
        userCustomization,
        themeCatalog,
        uiCustomizationPolicy: moduleUi.customizationPolicy,
        appId: moduleUi.appId,
        moduleId: moduleUi.moduleId,
      }).theme,
    [
      hostContext,
      hostTheme,
      moduleThemeOverride,
      userCustomization,
      themeCatalog,
      moduleUi.customizationPolicy,
      moduleUi.appId,
      moduleUi.moduleId,
    ]
  );

  const registry = useMemo(
    () => componentRegistry ?? createMusicComponentRegistry(true),
    [componentRegistry]
  );

  const actionRegistry = useMemo(
    () =>
      actionRegistryOverride ??
      createMusicDemoActionRegistry({
        getState: () => state,
        setState,
        onResetAppearance,
        onNavigateScreen: setActiveScreenId,
      }),
    [actionRegistryOverride, state, onResetAppearance]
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
        ui: moduleUi,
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
        message: `Host bridged ${binding.actionId}`,
      });
    },
    [moduleUi, hostContext, actionRegistry, state, onActionResult]
  );

  return (
    <View
      testID="hosted-workspace-chrome"
      style={{
        flex: 1,
        backgroundColor: hostResolvedTheme.colors.canvas,
      }}
    >
      <View
        testID="hosted-workspace-toolbar"
        style={{
          backgroundColor: hostResolvedTheme.colors.surfaceElevated,
          borderBottomColor: hostResolvedTheme.colors.borderStrong,
          borderBottomWidth: hostResolvedTheme.borders.widths.thin,
          paddingHorizontal: hostResolvedTheme.spacing.lg,
          paddingVertical: hostResolvedTheme.spacing.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: hostResolvedTheme.spacing.sm,
        }}
      >
        <View>
          <Text
            accessibilityRole="header"
            style={{
              color: hostResolvedTheme.colors.textPrimary,
              fontFamily: hostResolvedTheme.typography.fontFamilySans,
              fontSize: hostResolvedTheme.typography.sizes.md,
              fontWeight: hostResolvedTheme.typography.weights.bold,
            }}
          >
            {hostTitle}
          </Text>
          <Text
            style={{
              color: hostResolvedTheme.colors.textMuted,
              fontFamily: hostResolvedTheme.typography.fontFamilySans,
              fontSize: hostResolvedTheme.typography.sizes.xs,
            }}
          >
            Hosted Module: {moduleUi.title} · Profile: {hostContext.profileId}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: hostResolvedTheme.spacing.xs }}>
          {(moduleUi.navigation?.tabs ?? []).map((tab) => {
            const active = activeScreenId === tab.screenId;
            return (
              <Pressable
                key={tab.id}
                testID={`host-nav-${tab.id}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setActiveScreenId(tab.screenId)}
                style={{
                  minHeight: 36,
                  paddingHorizontal: hostResolvedTheme.spacing.md,
                  borderRadius: hostResolvedTheme.borders.radii.sm,
                  backgroundColor: active
                    ? hostResolvedTheme.colors.accent
                    : hostResolvedTheme.colors.surfaceMuted,
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    color: active
                      ? hostResolvedTheme.colors.textOnAccent
                      : hostResolvedTheme.colors.textPrimary,
                    fontSize: hostResolvedTheme.typography.sizes.xs,
                    fontWeight: hostResolvedTheme.typography.weights.semibold,
                  }}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <PteRenderer
          ui={moduleUi}
          hostContext={hostContext}
          hostTheme={hostTheme}
          moduleTheme={moduleThemeOverride}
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
      </View>
    </View>
  );
};
