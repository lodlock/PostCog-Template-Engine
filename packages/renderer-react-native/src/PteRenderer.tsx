import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionBindingSpec,
  JsonPrimitive,
  PostCogHostContextData,
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  ResolvedTheme,
  SelectOptionSpec,
} from '@postcog/schemas';
import {
  AppStateMap,
  ConfirmationRequest,
  LocalizationOptions,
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
import { Pressable, ScrollView, Text, View } from 'react-native';
import { PteContextValue, PteRendererProvider } from './context';
import { PteNodeView } from './PteNodeView';
import { PteShellView } from './PteShellView';

/** Extra information passed with a dispatch request. */
export interface PteDispatchMeta {
  /** True when the renderer obtained the user's confirmation for this exact request. */
  confirmed: boolean;
}

export interface PteInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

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
  /** Language, fallback language and host translation function. */
  localization?: LocalizationOptions;
  /** Host-supplied runtime option lists (`field.optionsSource`). */
  optionSources?: Record<string, SelectOptionSpec[]>;
  /** Nodes to reveal and expand, e.g. from validation error `recovery.revealNodeIds`. */
  revealNodeIds?: string[];
  /**
   * Who owns vertical scrolling. 'renderer' (default) wraps the screen in one ScrollView;
   * 'host' renders a plain View so a host screen that already scrolls has no nested scroller.
   */
  scrollMode?: 'renderer' | 'host';
  /** Safe-area insets supplied by the host (PTE does not depend on a safe-area library). */
  contentInsets?: PteInsets;
  onStateChange: (stateKey: string, value: JsonPrimitive | JsonPrimitive[]) => void;
  onDispatchAction: (
    binding: ActionBindingSpec,
    sourceNodeId: string,
    resolvedTree: ResolvedPresentationTree,
    meta: PteDispatchMeta
  ) => void;
  /**
   * Host confirmation dialog for actions with `confirmationRequired` (e.g. a native Alert).
   * When omitted, the renderer shows its own inline confirmation panel.
   */
  onConfirmAction?: (request: ConfirmationRequest) => boolean | Promise<boolean>;
  /** Selecting a screen (tabs). When supplied, the host owns navigation. */
  onSelectScreen?: (screenId: string) => void;
  onTogglePanelCollapse?: (nodeId: string, nextCollapsed: boolean) => void;
  /** Component render failures, for host logging. Errors are never shown to the user. */
  onComponentError?: (error: unknown, info: { nodeId: string; componentType: string }) => void;
  onResolved?: (details: {
    theme: ResolvedTheme;
    tree: ResolvedPresentationTree;
    diagnostics: PteDiagnostic[];
  }) => void;
}

const DEFAULT_REGISTRY = createDefaultComponentRegistry();
const NO_ERRORS: Record<string, string> = Object.freeze({}) as Record<string, string>;

interface PendingConfirmation {
  binding: ActionBindingSpec;
  sourceNodeId: string;
  request: ConfirmationRequest;
}

function useLatest<T>(value: T): React.MutableRefObject<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

function findAction(tree: ResolvedPresentationTree, ui: PostCogUiDefinition, sourceNodeId: string): ActionBindingSpec | undefined {
  const header = ui.shell?.headerActions?.find((h) => h.id === sourceNodeId);
  if (header) return header.action;
  const visit = (nodes: ResolvedNode[]): ActionBindingSpec | undefined => {
    for (const n of nodes) {
      if (n.spec.id === sourceNodeId) return n.spec.action;
      const found = visit(n.children);
      if (found) return found;
    }
    return undefined;
  };
  return tree.activeScreen ? visit(tree.activeScreen.children) : undefined;
}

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
  fieldErrors = NO_ERRORS,
  componentRegistry,
  localization,
  optionSources,
  revealNodeIds,
  scrollMode = 'renderer',
  contentInsets,
  onStateChange,
  onDispatchAction,
  onConfirmAction,
  onSelectScreen,
  onTogglePanelCollapse,
  onComponentError,
  onResolved,
}) => {
  const [uncontrolledScreenId, setUncontrolledScreenId] = useState<string | undefined>(
    ui.defaults?.defaultScreenId
  );
  const [sessionCollapsedState, setSessionCollapsedState] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<PendingConfirmation | null>(null);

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
        definitionThemeId: ui.defaults?.themeId,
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
      ui.defaults?.themeId,
    ]
  );

  // Structural sharing: unchanged nodes keep their identity, so memoized views skip them.
  const previousTreeRef = useRef<ResolvedPresentationTree | undefined>(undefined);
  const tree = useMemo(() => {
    const next = resolvePresentationTree({
      ui,
      hostContext,
      userCustomization,
      state,
      activeScreenId: effectiveActiveScreenId,
      sessionCollapsedState,
      revealNodeIds,
      optionSources,
      localization,
      previousTree: previousTreeRef.current,
    });
    return next;
  }, [ui, hostContext, userCustomization, state, effectiveActiveScreenId, sessionCollapsedState, revealNodeIds, optionSources, localization]);
  previousTreeRef.current = tree;

  const combinedDiagnostics = useMemo(
    () => [...themeResolution.diagnostics, ...tree.diagnostics],
    [themeResolution.diagnostics, tree.diagnostics]
  );

  useEffect(() => {
    if (onResolved) {
      onResolved({ theme: themeResolution.theme, tree, diagnostics: combinedDiagnostics });
    }
  }, [onResolved, themeResolution.theme, tree, combinedDiagnostics]);

  // Latest values behind stable callbacks (PTE-AUD-009).
  const stateRef = useLatest(state);
  const treeRef = useLatest(tree);
  const fieldErrorsRef = useLatest(fieldErrors);
  const uiRef = useLatest(ui);
  const handlersRef = useLatest({
    onStateChange,
    onDispatchAction,
    onConfirmAction,
    onSelectScreen,
    onTogglePanelCollapse,
    onComponentError,
  });

  const dispatchWithConfirmation = useCallback(
    (binding: ActionBindingSpec, sourceNodeId: string) => {
      const currentTree = treeRef.current;
      // The declared binding of the source control decides whether confirmation is needed.
      const declared = findAction(currentTree, uiRef.current, sourceNodeId) ?? binding;
      const confirmation = declared.confirmationRequired;
      if (!confirmation) {
        handlersRef.current.onDispatchAction(binding, sourceNodeId, currentTree, { confirmed: false });
        return;
      }
      const t = currentTree.translator;
      const request: ConfirmationRequest = {
        actionId: declared.actionId,
        sourceNodeId,
        screenId: currentTree.activeScreenId,
        title: t.t(confirmation.titleKey, confirmation.title) ?? confirmation.title,
        message: t.t(confirmation.messageKey, confirmation.message) ?? confirmation.message,
        confirmLabel: t.t(confirmation.confirmLabelKey, confirmation.confirmLabel ?? t.t('pte.confirm.confirm', 'Confirm')),
        cancelLabel: t.t(confirmation.cancelLabelKey, confirmation.cancelLabel ?? t.t('pte.confirm.cancel', 'Cancel')),
      };
      const hostConfirm = handlersRef.current.onConfirmAction;
      if (hostConfirm) {
        Promise.resolve()
          .then(() => hostConfirm(request))
          .then(
            (ok) => {
              if (ok === true) {
                handlersRef.current.onDispatchAction(binding, sourceNodeId, treeRef.current, { confirmed: true });
              }
            },
            () => undefined
          );
        return;
      }
      setPending({ binding, sourceNodeId, request });
    },
    [handlersRef, treeRef, uiRef]
  );

  const callbacks: PteRenderCallbacks = useMemo(
    () => ({
      get state() {
        return stateRef.current;
      },
      get activeScreenId() {
        return treeRef.current.activeScreenId;
      },
      get fieldErrors() {
        return fieldErrorsRef.current;
      },
      translate: (key: string, fallback: string, params?: Record<string, string | number>) =>
        treeRef.current.translator.t(key, fallback, params) ?? fallback,
      onComponentError: (error: unknown, info: { nodeId: string; componentType: string }) =>
        handlersRef.current.onComponentError?.(error, info),
      onStateChange: (stateKey: string, value: JsonPrimitive | JsonPrimitive[]) =>
        handlersRef.current.onStateChange(stateKey, value),
      onDispatchAction: dispatchWithConfirmation,
      onTogglePanelCollapse: (nodeId: string, nextCollapsed: boolean) => {
        setSessionCollapsedState((prev) => ({ ...prev, [nodeId]: nextCollapsed }));
        handlersRef.current.onTogglePanelCollapse?.(nodeId, nextCollapsed);
      },
      onSelectScreen: (screenId: string) => {
        const hostSelect = handlersRef.current.onSelectScreen;
        if (hostSelect) hostSelect(screenId);
        else setUncontrolledScreenId(screenId);
      },
    }),
    [dispatchWithConfirmation, fieldErrorsRef, handlersRef, stateRef, treeRef]
  );

  // Hosts often rebuild hostContext or theme objects on every render. Keep the previous theme
  // object while its content is equal so memoized nodes are not invalidated (PTE-AUD-009).
  const stableThemeRef = useRef<{ json: string; theme: ResolvedTheme } | undefined>(undefined);
  const themeJson = useMemo(() => JSON.stringify(themeResolution.theme), [themeResolution.theme]);
  if (!stableThemeRef.current || stableThemeRef.current.json !== themeJson) {
    stableThemeRef.current = { json: themeJson, theme: themeResolution.theme };
  }
  const theme = stableThemeRef.current.theme;
  // Context changes only with theme or registry; state changes flow through node identity.
  const contextValue: PteContextValue = useMemo(() => ({ theme, registry, callbacks }), [theme, registry, callbacks]);

  const activeScreen = tree.activeScreen;
  const t = tree.translator;
  const insets = {
    paddingTop: contentInsets?.top ?? 0,
    paddingRight: contentInsets?.right ?? 0,
    paddingBottom: contentInsets?.bottom ?? 0,
    paddingLeft: contentInsets?.left ?? 0,
  };

  const banners: React.ReactNode[] = [];
  if (!tree.availability.available) {
    banners.push(
      <StatusBanner
        key="unavailable"
        testID="pte-banner-unavailable"
        theme={theme}
        text={t.t('pte.banner.unavailable', 'This feature needs capabilities that are not available here. Its actions are disabled.') ?? ''}
      />
    );
  } else if (activeScreen && activeScreen.blockingNodeIds.length > 0) {
    banners.push(
      <StatusBanner
        key="degraded"
        testID="pte-banner-degraded"
        theme={theme}
        text={t.t('pte.banner.degraded', 'Some required parts of this screen are not available. Its actions are disabled.') ?? ''}
      />
    );
  }

  const screenBody = activeScreen ? (
    <View
      style={{
        width: '100%',
        maxWidth: activeScreen.spec.responsive?.maxContentWidth,
        gap: theme.spacing.md,
      }}
    >
      {banners}
      {activeScreen.children.map((child: ResolvedNode) => (
        <PteNodeView key={child.spec.id} node={child} fieldErrors={fieldErrors} activeScreenId={tree.activeScreenId} />
      ))}
    </View>
  ) : null;

  const containerStyle = {
    padding: theme.spacing.lg,
    alignItems: (activeScreen?.spec.responsive?.maxContentWidth ? 'center' : 'stretch') as 'center' | 'stretch',
  };

  const content = activeScreen ? (
    scrollMode === 'host' ? (
      <View testID={`pte-screen-${activeScreen.spec.id}`} style={{ backgroundColor: theme.colors.canvas, ...containerStyle }}>
        {screenBody}
      </View>
    ) : (
      <ScrollView
        testID={`pte-screen-${activeScreen.spec.id}`}
        // PTE-AUD-010: taps on buttons work while the soft keyboard is open.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1, backgroundColor: theme.colors.canvas }}
        contentContainerStyle={containerStyle}
      >
        {screenBody}
      </ScrollView>
    )
  ) : (
    <View testID="pte-empty-screen" style={{ padding: theme.spacing.lg }}>
      <Text style={{ color: theme.colors.textSecondary }}>
        {t.t('pte.screen.empty', 'No active screen defined.')}
      </Text>
    </View>
  );

  const confirmPanel = pending ? (
    <ConfirmationPanel
      theme={theme}
      request={pending.request}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const p = pending;
        setPending(null);
        handlersRef.current.onDispatchAction(p.binding, p.sourceNodeId, treeRef.current, { confirmed: true });
      }}
    />
  ) : null;

  return (
    <PteRendererProvider value={contextValue}>
      <View style={{ flex: scrollMode === 'host' ? undefined : 1, ...insets }}>
        {tree.renderShell ? (
          <PteShellView ui={ui} resolvedTree={tree} theme={theme} callbacks={callbacks} scrollMode={scrollMode}>
            {content}
          </PteShellView>
        ) : (
          <View testID={`pte-module-root-${ui.id}`} style={{ flex: scrollMode === 'host' ? undefined : 1, backgroundColor: theme.colors.canvas }}>
            {content}
          </View>
        )}
        {confirmPanel}
      </View>
    </PteRendererProvider>
  );
};

const StatusBanner: React.FC<{ testID: string; theme: ResolvedTheme; text: string }> = ({ testID, theme, text }) => (
  <View
    testID={testID}
    accessibilityRole="alert"
    accessibilityLiveRegion="polite"
    style={{
      backgroundColor: theme.colors.warningSurface,
      borderColor: theme.colors.warning,
      borderWidth: theme.borders.widths.thin,
      borderRadius: theme.borders.radii.md,
      padding: theme.spacing.md,
    }}
  >
    <Text style={{ color: theme.colors.textPrimary, fontFamily: theme.typography.fontFamilySans, fontSize: theme.typography.sizes.sm }}>
      {text}
    </Text>
  </View>
);

/**
 * Inline confirmation step (PTE-AUD-007). Rendered as an overlay inside the renderer so it
 * works without native modules; hosts that prefer a native dialog pass `onConfirmAction`.
 */
const ConfirmationPanel: React.FC<{
  theme: ResolvedTheme;
  request: ConfirmationRequest;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ theme, request, onConfirm, onCancel }) => {
  const buttonStyle = (primary: boolean) => ({
    minHeight: Math.max(48, theme.spacing.xl * 2),
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borders.radii.md,
    borderWidth: theme.borders.widths.thin,
    borderColor: primary ? theme.colors.danger : theme.colors.borderStrong,
    backgroundColor: primary ? theme.colors.danger : theme.colors.surfaceMuted,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    flexGrow: 1,
  });
  return (
    <View
      testID="pte-confirmation"
      accessibilityViewIsModal
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: 'rgba(0,0,0,0.4)',
        justifyContent: 'center',
        padding: theme.spacing.lg,
      }}
    >
      <View
        accessibilityRole="alert"
        style={{
          backgroundColor: theme.colors.surfaceElevated,
          borderRadius: theme.borders.radii.lg,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
          maxWidth: 480,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <Text accessibilityRole="header" style={{ color: theme.colors.textPrimary, fontSize: theme.typography.sizes.lg, fontWeight: theme.typography.weights.bold, fontFamily: theme.typography.fontFamilySans }}>
          {request.title}
        </Text>
        <Text style={{ color: theme.colors.textSecondary, fontSize: theme.typography.sizes.sm, fontFamily: theme.typography.fontFamilySans }}>
          {request.message}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}>
          <Pressable testID="pte-confirmation-cancel" accessibilityRole="button" accessibilityLabel={request.cancelLabel} onPress={onCancel} style={buttonStyle(false)}>
            <Text style={{ color: theme.colors.textPrimary, fontWeight: theme.typography.weights.semibold }}>{request.cancelLabel}</Text>
          </Pressable>
          <Pressable testID="pte-confirmation-confirm" accessibilityRole="button" accessibilityLabel={request.confirmLabel} onPress={onConfirm} style={buttonStyle(true)}>
            <Text style={{ color: theme.colors.textOnAccent, fontWeight: theme.typography.weights.semibold }}>{request.confirmLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
};
