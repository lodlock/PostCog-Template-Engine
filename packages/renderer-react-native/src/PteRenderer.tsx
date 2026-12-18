import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActionBindingSpec,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  ResolvedTheme,
} from '@postcog/schemas';
import {
  AppStateMap,
  PteDiagnostic,
  ResolvedNode,
  ResolvedPresentationTree,
  resolvePresentationTree,
  resolveTheme,
} from '@postcog/core';
import {
  ComponentRegistry,
  createDefaultComponentRegistry,
  PteRenderCallbacks,
} from '@postcog/components-react-native';
import { ScrollView, Text, View } from 'react-native';
import { PteRendererProvider } from './context';
import { PteNodeView } from './PteNodeView';
import { PteShellView } from './PteShellView';

export interface PteRendererProps {
  ui: PostCogUiDefinition;
  hostContext: PostCogHostContextData;
  applicationTheme?: PostCogThemeDefinition;
  hostTheme?: PostCogThemeDefinition;
  moduleTheme?: PostCogThemeDefinition;
  themeCatalog?: Record<string, PostCogThemeDefinition>;
  userCustomization?: PostCogUserCustomization;
  state: AppStateMap;
  activeScreenId?: string;
  fieldErrors?: Record<string, string>;
  componentRegistry?: ComponentRegistry;
  onStateChange: (stateKey: string, value: JsonPrimitive | JsonPrimitive[]) => void;
  onDispatchAction: (
    binding: ActionBindingSpec,
    sourceNodeId: string,
    resolvedTree: ResolvedPresentationTree
  ) => void;
  onSelectScreen?: (screenId: string) => void;
  onTogglePanelCollapse?: (nodeId: string, nextCollapsed: boolean) => void;
  onResolved?: (details: {
    theme: ResolvedTheme;
    tree: ResolvedPresentationTree;
    diagnostics: PteDiagnostic[];
  }) => void;
}

const DEFAULT_REGISTRY = createDefaultComponentRegistry();

export const PteRenderer: React.FC<PteRendererProps> = ({
  ui,
  hostContext,
  applicationTheme,
  hostTheme,
  moduleTheme,
  themeCatalog,
  userCustomization,
  state,
  activeScreenId,
  fieldErrors = {},
  componentRegistry,
  onStateChange,
  onDispatchAction,
  onSelectScreen,
  onTogglePanelCollapse,
  onResolved,
}) => {
  const [uncontrolledScreenId, setUncontrolledScreenId] = useState<string | undefined>(
    ui.defaults?.defaultScreenId
  );
  const [sessionCollapsedState, setSessionCollapsedState] = useState<Record<string, boolean>>({});

  const effectiveActiveScreenId = activeScreenId ?? uncontrolledScreenId;
  const registry = componentRegistry ?? DEFAULT_REGISTRY;

  const themeResolution = useMemo(
    () =>
      resolveTheme({
        hostContext,
        applicationTheme,
        hostTheme,
        moduleTheme,
        userCustomization,
        themeCatalog,
        uiCustomizationPolicy: ui.customizationPolicy,
        appId: ui.appId,
        moduleId: ui.moduleId,
      }),
    [
      hostContext,
      applicationTheme,
      hostTheme,
      moduleTheme,
      userCustomization,
      themeCatalog,
      ui.customizationPolicy,
      ui.appId,
      ui.moduleId,
    ]
  );

  const tree = useMemo(
    () =>
      resolvePresentationTree({
        ui,
        hostContext,
        userCustomization,
        state,
        activeScreenId: effectiveActiveScreenId,
        sessionCollapsedState,
      }),
    [ui, hostContext, userCustomization, state, effectiveActiveScreenId, sessionCollapsedState]
  );

  const combinedDiagnostics = useMemo(
    () => [...themeResolution.diagnostics, ...tree.diagnostics],
    [themeResolution.diagnostics, tree.diagnostics]
  );

  useEffect(() => {
    if (onResolved) {
      onResolved({
        theme: themeResolution.theme,
        tree,
        diagnostics: combinedDiagnostics,
      });
    }
  }, [onResolved, themeResolution.theme, tree, combinedDiagnostics]);

  const handleSelectScreen = useCallback(
    (screenId: string) => {
      if (onSelectScreen) {
        onSelectScreen(screenId);
      } else {
        setUncontrolledScreenId(screenId);
      }
    },
    [onSelectScreen]
  );

  const handleTogglePanel = useCallback(
    (nodeId: string, nextCollapsed: boolean) => {
      setSessionCollapsedState((prev) => ({ ...prev, [nodeId]: nextCollapsed }));
      if (onTogglePanelCollapse) {
        onTogglePanelCollapse(nodeId, nextCollapsed);
      }
    },
    [onTogglePanelCollapse]
  );

  const handleDispatch = useCallback(
    (binding: ActionBindingSpec, sourceNodeId: string) => {
      onDispatchAction(binding, sourceNodeId, tree);
    },
    [onDispatchAction, tree]
  );

  const callbacks: PteRenderCallbacks = useMemo(
    () => ({
      state,
      activeScreenId: tree.activeScreenId,
      fieldErrors,
      onStateChange,
      onDispatchAction: handleDispatch,
      onTogglePanelCollapse: handleTogglePanel,
      onSelectScreen: handleSelectScreen,
    }),
    [
      state,
      tree.activeScreenId,
      fieldErrors,
      onStateChange,
      handleDispatch,
      handleTogglePanel,
      handleSelectScreen,
    ]
  );

  const theme = themeResolution.theme;
  const activeScreen = tree.activeScreen;

  const content = activeScreen ? (
    <ScrollView
      testID={`pte-screen-${activeScreen.spec.id}`}
      style={{ flex: 1, backgroundColor: theme.colors.canvas }}
      contentContainerStyle={{
        padding: theme.spacing.lg,
        alignItems: activeScreen.spec.responsive?.maxContentWidth ? 'center' : 'stretch',
      }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: activeScreen.spec.responsive?.maxContentWidth,
          gap: theme.spacing.md,
        }}
      >
        {activeScreen.children.map((child: ResolvedNode) => (
          <PteNodeView key={child.spec.id} node={child} />
        ))}
      </View>
    </ScrollView>
  ) : (
    <View testID="pte-empty-screen" style={{ padding: theme.spacing.lg }}>
      <Text style={{ color: theme.colors.textSecondary }}>No active screen defined.</Text>
    </View>
  );

  return (
    <PteRendererProvider value={{ theme, registry, callbacks }}>
      {tree.renderShell ? (
        <PteShellView ui={ui} resolvedTree={tree} theme={theme} callbacks={callbacks}>
          {content}
        </PteShellView>
      ) : (
        <View testID={`pte-module-root-${ui.id}`} style={{ flex: 1, backgroundColor: theme.colors.canvas }}>
          {content}
        </View>
      )}
    </PteRendererProvider>
  );
};
