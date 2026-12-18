import { CUSTOM_COMPONENT_TYPE_PATTERN } from '@postcog/schemas';
import {
  PteButton,
  PteMultilineInput,
  PteNumericInput,
  PteSelect,
  PteSlider,
  PteTextInput,
  PteToggle,
} from './primitives/controls';
import {
  PteCard,
  PteCollapsiblePanel,
  PteDivider,
  PteHStack,
  PteScreen,
  PteSection,
  PteTabs,
  PteVStack,
} from './primitives/layout';
import { PteHeading, PteStatusIndicator, PteText } from './primitives/typography';
import { PteComponent } from './types';

const CUSTOM_TYPE_REGEX = new RegExp(CUSTOM_COMPONENT_TYPE_PATTERN);

export interface ComponentRegistry {
  get: (type: string) => PteComponent | undefined;
  has: (type: string) => boolean;
  register: (type: string, component: PteComponent, options?: { allowBuiltInOverride?: boolean }) => void;
  listTypes: () => string[];
  clone: () => ComponentRegistry;
}

export function createComponentRegistry(
  initial?: Record<string, PteComponent>
): ComponentRegistry {
  const map = new Map<string, PteComponent>(Object.entries(initial ?? {}));

  return {
    get(type) {
      return map.get(type);
    },
    has(type) {
      return map.has(type);
    },
    register(type, component, options) {
      const isBuiltIn = map.has(type) && !CUSTOM_TYPE_REGEX.test(type);
      if (isBuiltIn && !options?.allowBuiltInOverride) {
        throw new Error(
          `Cannot override built-in component "${type}" without allowBuiltInOverride: true.`
        );
      }
      if (!map.has(type) && !CUSTOM_TYPE_REGEX.test(type)) {
        throw new Error(
          `Custom component type "${type}" must use vendor namespace syntax (e.g. "music:waveform-preview").`
        );
      }
      map.set(type, component);
    },
    listTypes() {
      return Array.from(map.keys());
    },
    clone() {
      const clonedEntries: Record<string, PteComponent> = {};
      for (const [k, v] of map.entries()) {
        clonedEntries[k] = v;
      }
      return createComponentRegistry(clonedEntries);
    },
  };
}

export function createDefaultComponentRegistry(): ComponentRegistry {
  return createComponentRegistry({
    screen: PteScreen,
    vstack: PteVStack,
    hstack: PteHStack,
    section: PteSection,
    card: PteCard,
    divider: PteDivider,
    'collapsible-panel': PteCollapsiblePanel,
    tabs: PteTabs,
    heading: PteHeading,
    text: PteText,
    'status-indicator': PteStatusIndicator,
    button: PteButton,
    'text-input': PteTextInput,
    'multiline-input': PteMultilineInput,
    'numeric-input': PteNumericInput,
    toggle: PteToggle,
    select: PteSelect,
    slider: PteSlider,
  });
}
