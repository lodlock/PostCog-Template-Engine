// Shared builders for the independent audit suite. Audit-only; not part of any package.
import {
  createHostedContext,
  createStandaloneHostContext,
} from '@postcog/core';
import {
  ComponentNodeSpec,
  PostCogHostContextData,
  PostCogUiDefinition,
  PTE_SCHEMA_VERSION,
} from '@postcog/schemas';

export function uiWith(children: ComponentNodeSpec[], extra: Partial<PostCogUiDefinition> = {}): PostCogUiDefinition {
  return {
    schemaVersion: PTE_SCHEMA_VERSION,
    id: 'audit.ui',
    kind: 'module',
    moduleId: 'audit.module',
    title: 'Audit UI',
    version: '1.0.0',
    defaults: { defaultScreenId: 's.main', presentationMode: 'advanced' },
    screens: [{ id: 's.main', route: '/main', title: 'Main', children }],
    ...extra,
  };
}

export function standalone(profileId = 'profile.a', extra: Partial<PostCogHostContextData['policy']> = {}): PostCogHostContextData {
  return createStandaloneHostContext({ profileId, policy: extra });
}

export function hosted(profileId = 'profile.a', policy: PostCogHostContextData['policy'] = {}): PostCogHostContextData {
  return createHostedContext({ hostId: 'audit.host', profileId, policy });
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.getOwnPropertyNames(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}
