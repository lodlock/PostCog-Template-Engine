import React, { useMemo, useState } from 'react';
import {
  createHostedContext,
  createStandaloneHostContext,
  PteConfigurationStore,
} from '@postcog/core';
import {
  PostCogThemeDefinition,
  PostCogUiDefinition,
  PostCogUserCustomization,
  PresentationMode,
  PTE_SCHEMA_VERSION,
  ThemeAppearanceMode,
  ThemeDensity,
} from '@postcog/schemas';
import {
  createMusicComponentRegistry,
  StandaloneMusicApp,
} from '@postcog/example-standalone-demo';
import { HostedWorkspaceApp } from '@postcog/example-hosted-module-demo';

import musicStudioUiJson from '../../../templates/music-studio.ui.json';
import defaultLightThemeJson from '../../../themes/postcog-default-light.theme.json';
import defaultDarkThemeJson from '../../../themes/postcog-default-dark.theme.json';
import oceanStudioThemeJson from '../../../themes/postcog-ocean-studio.theme.json';
import highContrastThemeJson from '../../../themes/postcog-high-contrast.theme.json';

const musicStudioUi = musicStudioUiJson as unknown as PostCogUiDefinition;
const defaultLightTheme = defaultLightThemeJson as unknown as PostCogThemeDefinition;
const defaultDarkTheme = defaultDarkThemeJson as unknown as PostCogThemeDefinition;
const oceanStudioTheme = oceanStudioThemeJson as unknown as PostCogThemeDefinition;
const highContrastTheme = highContrastThemeJson as unknown as PostCogThemeDefinition;

const MODULE_ACCENT_OVERRIDE: PostCogThemeDefinition = {
  schemaVersion: PTE_SCHEMA_VERSION,
  id: 'module.music-studio.accent',
  name: 'Music Studio Coral Accent',
  version: '1.0.0',
  appearances: {
    light: {
      colors: {
        accent: '#E11D48',
        accentMuted: '#FFE4E6',
        accentPressed: '#BE123C',
      },
    },
    dark: {
      colors: {
        accent: '#FB7185',
        accentMuted: '#4C0519',
        accentPressed: '#F43F5E',
      },
    },
  },
};

const INITIAL_PROFILES: Record<string, PostCogUserCustomization> = {
  'profile.personal': {
    schemaVersion: PTE_SCHEMA_VERSION,
    profileId: 'profile.personal',
    global: {
      activeThemeId: 'postcog.default.light',
      appearance: 'light',
      density: 'comfortable',
      presentationMode: 'standard',
      componentStyling: { cornerStyle: 'rounded' },
    },
    modules: {
      'module.music-studio': {
        hiddenNodeIds: [],
      },
    },
  },
  'profile.studio': {
    schemaVersion: PTE_SCHEMA_VERSION,
    profileId: 'profile.studio',
    global: {
      activeThemeId: 'postcog.ocean-studio',
      appearance: 'dark',
      density: 'compact',
      presentationMode: 'advanced',
      componentStyling: { cornerStyle: 'sharp' },
    },
    modules: {
      'module.music-studio': {
        hiddenNodeIds: ['music.lyrics'],
      },
    },
  },
};

const ACCENT_PRESETS = [
  { label: 'Theme Default', value: '' },
  { label: 'Indigo (#4F46E5)', value: '#4F46E5' },
  { label: 'Emerald (#059669)', value: '#059669' },
  { label: 'Amber (#D97706)', value: '#D97706' },
  { label: 'Rose (#E11D48)', value: '#E11D48' },
];

export const PreviewWorkbench: React.FC = () => {
  const [store] = useState(() => {
    const s = new PteConfigurationStore({
      ui: musicStudioUi,
      theme: defaultLightTheme,
      themes: [defaultLightTheme, defaultDarkTheme, oceanStudioTheme, highContrastTheme],
    });
    s.setProfileCustomization('profile.personal', INITIAL_PROFILES['profile.personal']);
    s.setProfileCustomization('profile.studio', INITIAL_PROFILES['profile.studio']);
    return s;
  });

  const [mode, setMode] = useState<'standalone' | 'hosted'>('standalone');
  const [activeProfileId, setActiveProfileId] = useState<'profile.personal' | 'profile.studio'>(
    'profile.personal'
  );
  const [profiles, setProfiles] = useState<Record<string, PostCogUserCustomization>>(INITIAL_PROFILES);
  const [allowModuleAccent, setAllowModuleAccent] = useState(false);
  const [referenceCapAuthorized, setReferenceCapAuthorized] = useState(true);
  const [registerWaveform, setRegisterWaveform] = useState(true);
  const [themeCatalog, setThemeCatalog] = useState<Record<string, PostCogThemeDefinition>>(() =>
    store.getThemeCatalogRecord()
  );
  const [themeJsonText, setThemeJsonText] = useState(() => store.exportThemeJson());
  const [importFeedback, setImportFeedback] = useState<string>('Ready');
  const [actionLog, setActionLog] = useState<string[]>([]);

  const activeUser = profiles[activeProfileId];
  const activeGlobal = activeUser.global ?? {};
  const activeModulePrefs = activeUser.modules?.['module.music-studio'] ?? {};
  const hiddenIds = activeModulePrefs.hiddenNodeIds ?? [];

  const updateCurrentProfile = (
    updater: (current: PostCogUserCustomization) => PostCogUserCustomization
  ) => {
    setProfiles((prev) => {
      const nextProfile = updater(prev[activeProfileId]);
      store.setProfileCustomization(activeProfileId, nextProfile);
      return {
        ...prev,
        [activeProfileId]: nextProfile,
      };
    });
  };

  const toggleHiddenNode = (nodeId: string) => {
    updateCurrentProfile((curr) => {
      const existing = curr.modules?.['module.music-studio']?.hiddenNodeIds ?? [];
      const nextHidden = existing.includes(nodeId)
        ? existing.filter((id) => id !== nodeId)
        : [...existing, nodeId];
      return {
        ...curr,
        modules: {
          ...curr.modules,
          'module.music-studio': {
            ...curr.modules?.['module.music-studio'],
            hiddenNodeIds: nextHidden,
          },
        },
      };
    });
  };

  const handleResetProfile = () => {
    const reset = store.resetProfileCustomization(activeProfileId);
    setProfiles((prev) => ({
      ...prev,
      [activeProfileId]: reset,
    }));
    setImportFeedback(`Reset customization for ${activeProfileId} to clean defaults.`);
  };

  const handleExportTheme = () => {
    const activeThemeId = activeGlobal.activeThemeId ?? 'postcog.default.light';
    const target = themeCatalog[activeThemeId] ?? store.getActiveTheme();
    setThemeJsonText(store.exportThemeJson(target));
    setImportFeedback(`Exported theme "${target.id}" JSON.`);
  };

  const handleImportTheme = () => {
    const outcome = store.importThemeJson(themeJsonText);
    if (!outcome.accepted || !outcome.value) {
      setImportFeedback(
        `Rejected invalid theme (active config preserved): ${outcome.diagnostics
          .map((d) => `${d.code}: ${d.message}`)
          .join(' | ')}`
      );
      return;
    }
    const importedTheme = outcome.value;
    setThemeCatalog(store.getThemeCatalogRecord());
    updateCurrentProfile((curr) => ({
      ...curr,
      global: {
        ...curr.global,
        activeThemeId: importedTheme.id,
      },
    }));
    setImportFeedback(`Imported and activated theme "${importedTheme.id}".`);
  };

  const handleLoadBrokenSample = () => {
    setThemeJsonText(
      JSON.stringify(
        {
          schemaVersion: '99.0.0',
          id: 'broken.theme',
          name: 'Broken Theme',
          version: '1.0.0',
          appearances: {
            light: {
              colors: {
                accent: 'javascript:alert(1)',
              },
            },
          },
        },
        null,
        2
      )
    );
    setImportFeedback('Loaded invalid theme JSON sample; click "Import Theme JSON" to verify safe recovery.');
  };

  const componentRegistry = useMemo(
    () => createMusicComponentRegistry(registerWaveform),
    [registerWaveform]
  );

  const hostTheme = themeCatalog[activeGlobal.activeThemeId ?? 'postcog.default.dark'] ?? defaultDarkTheme;
  const appTheme = themeCatalog[activeGlobal.activeThemeId ?? 'postcog.default.light'] ?? defaultLightTheme;

  const hostContext = useMemo(() => {
    const caps = {
      'audio.referenceInput': { supported: true, authorized: referenceCapAuthorized },
      'music.localModel': { supported: true, authorized: true },
    };
    if (mode === 'standalone') {
      return createStandaloneHostContext({
        profileId: activeProfileId,
        appearance: activeGlobal.appearance ?? 'light',
        capabilities: caps,
      });
    }
    return createHostedContext({
      hostId: 'lodnarb.preview-host',
      profileId: activeProfileId,
      appearance: activeGlobal.appearance ?? 'dark',
      capabilities: caps,
      policy: {
        renderModuleShell: false,
        allowUserThemeCustomization: true,
        allowUserColorOverrides: true,
        allowUserDensityOverride: true,
        allowUserModeSwitch: true,
        allowUserFieldHiding: true,
        allowUserSectionReordering: true,
        moduleThemePolicy: {
          allowModuleThemeOverrides: allowModuleAccent,
          allowAccentOverride: allowModuleAccent,
        },
      },
    });
  }, [mode, activeProfileId, activeGlobal.appearance, referenceCapAuthorized, allowModuleAccent]);

  const handleActionResult = (res: { actionId: string; dispatched: boolean; message: string }) => {
    setActionLog((prev) => [
      `[${mode}/${activeProfileId}] ${res.actionId} (${res.dispatched ? 'OK' : 'BLOCKED'}): ${res.message}`,
      ...prev.slice(0, 7),
    ]);
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: '#0f172a', color: '#f8fafc' }}>
      <aside
        style={{
          width: 360,
          padding: 16,
          borderRight: '1px solid #1e293b',
          background: '#111827',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          fontSize: 13,
        }}
      >
        <h1 style={{ margin: 0, fontSize: 16, color: '#e2e8f0' }}>
          PTE Preview Workbench
        </h1>
        <div style={{ color: '#94a3b8', fontSize: 12 }}>
          Rendering identical <code>templates/music-studio.ui.json</code> in Standalone or Hosted mode.
        </div>

        <label>
          <strong>Operating Mode</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <button
              data-testid="ctrl-mode-standalone"
              onClick={() => setMode('standalone')}
              style={btnStyle(mode === 'standalone')}
            >
              Standalone
            </button>
            <button
              data-testid="ctrl-mode-hosted"
              onClick={() => setMode('hosted')}
              style={btnStyle(mode === 'hosted')}
            >
              Hosted
            </button>
          </div>
        </label>

        <label>
          <strong>Active Profile (Isolated)</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <button
              data-testid="ctrl-profile-personal"
              onClick={() => setActiveProfileId('profile.personal')}
              style={btnStyle(activeProfileId === 'profile.personal')}
            >
              Personal
            </button>
            <button
              data-testid="ctrl-profile-studio"
              onClick={() => setActiveProfileId('profile.studio')}
              style={btnStyle(activeProfileId === 'profile.studio')}
            >
              Studio
            </button>
          </div>
        </label>

        <label>
          <strong>Appearance</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            {(['light', 'dark'] as ThemeAppearanceMode[]).map((app) => (
              <button
                key={app}
                data-testid={`ctrl-appearance-${app}`}
                onClick={() =>
                  updateCurrentProfile((c) => ({
                    ...c,
                    global: { ...c.global, appearance: app },
                  }))
                }
                style={btnStyle((activeGlobal.appearance ?? hostContext.appearance) === app)}
              >
                {app}
              </button>
            ))}
          </div>
        </label>

        <label>
          <strong>Base Theme</strong>
          <select
            data-testid="ctrl-theme-select"
            value={activeGlobal.activeThemeId ?? 'postcog.default.light'}
            onChange={(e) =>
              updateCurrentProfile((c) => ({
                ...c,
                global: { ...c.global, activeThemeId: e.target.value },
              }))
            }
            style={selectStyle}
          >
            {Object.values(themeCatalog).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.id})
              </option>
            ))}
          </select>
        </label>

        <label>
          <strong>User Accent Override</strong>
          <select
            data-testid="ctrl-accent-select"
            value={activeGlobal.colorOverrides?.accent ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              updateCurrentProfile((c) => ({
                ...c,
                global: {
                  ...c.global,
                  colorOverrides: val ? { accent: val } : undefined,
                },
              }));
            }}
            style={selectStyle}
          >
            {ACCENT_PRESETS.map((p) => (
              <option key={p.label} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'flex', gap: 8 }}>
          <label style={{ flex: 1 }}>
            <strong>Density</strong>
            <select
              data-testid="ctrl-density-select"
              value={activeGlobal.density ?? 'comfortable'}
              onChange={(e) =>
                updateCurrentProfile((c) => ({
                  ...c,
                  global: { ...c.global, density: e.target.value as ThemeDensity },
                }))
              }
              style={selectStyle}
            >
              <option value="compact">compact</option>
              <option value="comfortable">comfortable</option>
              <option value="spacious">spacious</option>
            </select>
          </label>

          <label style={{ flex: 1 }}>
            <strong>Corners</strong>
            <select
              data-testid="ctrl-corners-select"
              value={activeGlobal.componentStyling?.cornerStyle ?? 'rounded'}
              onChange={(e) =>
                updateCurrentProfile((c) => ({
                  ...c,
                  global: {
                    ...c.global,
                    componentStyling: {
                      cornerStyle: e.target.value as 'sharp' | 'rounded' | 'pill',
                    },
                  },
                }))
              }
              style={selectStyle}
            >
              <option value="sharp">sharp</option>
              <option value="rounded">rounded</option>
              <option value="pill">pill</option>
            </select>
          </label>
        </div>

        <label>
          <strong>Presentation Level</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            {(['basic', 'standard', 'advanced'] as PresentationMode[]).map((pm) => (
              <button
                key={pm}
                data-testid={`ctrl-pres-${pm}`}
                onClick={() =>
                  updateCurrentProfile((c) => ({
                    ...c,
                    global: { ...c.global, presentationMode: pm },
                  }))
                }
                style={btnStyle((activeGlobal.presentationMode ?? 'standard') === pm)}
              >
                {pm}
              </button>
            ))}
          </div>
        </label>

        <div>
          <strong>Optional Visibility & Protected Guard</strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
            <label>
              <input
                type="checkbox"
                checked={hiddenIds.includes('music.lyrics')}
                onChange={() => toggleHiddenNode('music.lyrics')}
              />{' '}
              Hide Lyrics (optional)
            </label>
            <label>
              <input
                type="checkbox"
                checked={hiddenIds.includes('section.reference-audio')}
                onChange={() => toggleHiddenNode('section.reference-audio')}
              />{' '}
              Hide Reference Audio section
            </label>
            <label>
              <input
                type="checkbox"
                checked={hiddenIds.includes('music.style')}
                onChange={() => toggleHiddenNode('music.style')}
              />{' '}
              Attempt hide Musical Style (protected)
            </label>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <strong>Host & Registry Controls</strong>
          <label>
            <input
              type="checkbox"
              checked={allowModuleAccent}
              onChange={(e) => setAllowModuleAccent(e.target.checked)}
            />{' '}
            Host permits module coral accent
          </label>
          <label>
            <input
              type="checkbox"
              checked={referenceCapAuthorized}
              onChange={(e) => setReferenceCapAuthorized(e.target.checked)}
            />{' '}
            Authorize audio.referenceInput
          </label>
          <label>
            <input
              type="checkbox"
              checked={registerWaveform}
              onChange={(e) => setRegisterWaveform(e.target.checked)}
            />{' '}
            Register custom music:waveform-preview
          </label>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button data-testid="ctrl-reset-profile" onClick={handleResetProfile} style={btnStyle(false)}>
            Reset Profile Customization
          </button>
        </div>

        <div style={{ borderTop: '1px solid #1e293b', paddingTop: 8 }}>
          <strong>Theme Export / Import & Recovery</strong>
          <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
            <button data-testid="ctrl-export-theme" onClick={handleExportTheme} style={btnStyle(false)}>
              Export Theme
            </button>
            <button data-testid="ctrl-import-theme" onClick={handleImportTheme} style={btnStyle(false)}>
              Import Theme JSON
            </button>
            <button data-testid="ctrl-broken-theme" onClick={handleLoadBrokenSample} style={btnStyle(false)}>
              Load Broken Sample
            </button>
          </div>
          <textarea
            data-testid="ctrl-theme-json"
            value={themeJsonText}
            onChange={(e) => setThemeJsonText(e.target.value)}
            rows={5}
            style={{
              width: '100%',
              marginTop: 6,
              background: '#020617',
              color: '#cbd5e1',
              border: '1px solid #334155',
              borderRadius: 4,
              fontFamily: 'monospace',
              fontSize: 11,
              padding: 6,
            }}
          />
          <div data-testid="ctrl-import-feedback" style={{ fontSize: 11, color: '#93c5fd', marginTop: 4 }}>
            {importFeedback}
          </div>
        </div>

        <div style={{ borderTop: '1px solid #1e293b', paddingTop: 8 }}>
          <strong>Action Dispatch Log</strong>
          <div data-testid="ctrl-action-log" style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>
            {actionLog.length === 0 ? 'No actions dispatched yet.' : actionLog.map((line, i) => <div key={i}>{line}</div>)}
          </div>
        </div>
      </aside>

      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        {mode === 'standalone' ? (
          <StandaloneMusicApp
            ui={musicStudioUi}
            applicationTheme={appTheme}
            themeCatalog={themeCatalog}
            userCustomization={activeUser}
            hostContextOverride={hostContext}
            componentRegistry={componentRegistry}
            onResetAppearance={handleResetProfile}
            onActionResult={handleActionResult}
          />
        ) : (
          <HostedWorkspaceApp
            moduleUi={musicStudioUi}
            hostTitle="Mock Orchestrator Host (LODNARB-style Shell)"
            hostTheme={hostTheme}
            moduleThemeOverride={MODULE_ACCENT_OVERRIDE}
            themeCatalog={themeCatalog}
            hostContextOverride={hostContext}
            userCustomization={activeUser}
            componentRegistry={componentRegistry}
            onResetAppearance={handleResetProfile}
            onActionResult={handleActionResult}
          />
        )}
      </main>
    </div>
  );
};

function btnStyle(active: boolean): React.CSSProperties {
  return {
    padding: '6px 10px',
    borderRadius: 6,
    border: active ? '1px solid #60a5fa' : '1px solid #334155',
    background: active ? '#1d4ed8' : '#1e293b',
    color: '#f8fafc',
    cursor: 'pointer',
    fontSize: 12,
  };
}

const selectStyle: React.CSSProperties = {
  width: '100%',
  marginTop: 4,
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid #334155',
  background: '#1e293b',
  color: '#f8fafc',
  fontSize: 12,
};
