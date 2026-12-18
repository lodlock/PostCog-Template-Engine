import {
  HostIntegrationPolicy,
  PostCogHostContextData,
  PTE_SCHEMA_VERSION,
  ThemeAppearanceMode,
} from '@postcog/schemas';

export function createStandaloneHostContext(options?: {
  profileId?: string;
  appearance?: ThemeAppearanceMode;
  capabilities?: PostCogHostContextData['capabilities'];
  policy?: HostIntegrationPolicy;
}): PostCogHostContextData {
  return {
    schemaVersion: PTE_SCHEMA_VERSION,
    mode: 'standalone',
    profileId: options?.profileId ?? 'default',
    appearance: options?.appearance ?? 'light',
    capabilities: options?.capabilities ?? {},
    policy: {
      renderModuleShell: true,
      allowUserThemeCustomization: true,
      allowUserColorOverrides: true,
      allowUserDensityOverride: true,
      allowUserModeSwitch: true,
      allowUserFieldHiding: true,
      allowUserSectionReordering: true,
      ...options?.policy,
    },
  };
}

export function createHostedContext(options: {
  hostId: string;
  profileId: string;
  appearance?: ThemeAppearanceMode;
  capabilities?: PostCogHostContextData['capabilities'];
  policy?: HostIntegrationPolicy;
}): PostCogHostContextData {
  return {
    schemaVersion: PTE_SCHEMA_VERSION,
    mode: 'hosted',
    hostId: options.hostId,
    profileId: options.profileId,
    appearance: options.appearance ?? 'light',
    capabilities: options.capabilities ?? {},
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
      ...options.policy,
    },
  };
}
