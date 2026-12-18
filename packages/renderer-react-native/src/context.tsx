import React, { createContext, useContext } from 'react';
import { ResolvedTheme } from '@postcog/schemas';
import { ComponentRegistry, PteRenderCallbacks } from '@postcog/components-react-native';

export interface PteContextValue {
  theme: ResolvedTheme;
  registry: ComponentRegistry;
  callbacks: PteRenderCallbacks;
}

const PteRendererContext = createContext<PteContextValue | null>(null);

export const PteRendererProvider: React.FC<{
  value: PteContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => {
  return <PteRendererContext.Provider value={value}>{children}</PteRendererContext.Provider>;
};

export function usePteContext(): PteContextValue {
  const ctx = useContext(PteRendererContext);
  if (!ctx) {
    throw new Error('usePteContext must be used inside <PteRenderer />.');
  }
  return ctx;
}
