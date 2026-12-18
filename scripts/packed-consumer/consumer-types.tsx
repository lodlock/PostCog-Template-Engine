// Type-level consumption check against the packed declaration files.
import React from 'react';
import { PTE_SCHEMA_VERSION, PostCogUiDefinition } from '@postcog/schemas';
import { createStandaloneHostContext, validateUiDefinition } from '@postcog/core';
import { createDefaultComponentRegistry, PteComponentProps } from '@postcog/components-react-native';
import { PteDispatchMeta, PteRenderer, PteRendererProps } from '@postcog/renderer-react-native';
import { createPteRepository, PteStorageAdapter, WriteResult } from '@postcog/persistence';
import { createInMemoryStorageAdapter } from '@postcog/persistence/testing';

const adapter: PteStorageAdapter = createInMemoryStorageAdapter();
export const pendingWrite: Promise<WriteResult> = createPteRepository({ adapter })
  .activateProfile('consumer')
  .saveCustomization({ schemaVersion: '1.1.0', profileId: 'consumer' });
export const meta: PteDispatchMeta = { confirmed: false };

const version: string = PTE_SCHEMA_VERSION;
const result = validateUiDefinition({});
const ui: PostCogUiDefinition | undefined = result.value;
const registry = createDefaultComponentRegistry();
const Custom: React.FC<PteComponentProps> = () => null;
registry.register('consumer:custom', Custom);

export function App(props: { ui: PostCogUiDefinition }): React.ReactElement {
  const rendererProps: PteRendererProps = {
    ui: props.ui,
    hostContext: createStandaloneHostContext({ profileId: version }),
    state: {},
    componentRegistry: registry,
    onStateChange: () => undefined,
    onDispatchAction: () => undefined,
  };
  return <PteRenderer {...rendererProps} />;
}

export const unused = ui;
