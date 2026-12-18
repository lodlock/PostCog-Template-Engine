// Fixtures copied from the repository by scripts/copy-fixtures.cjs (see manifest.json).
import type { PostCogThemeDefinition, PostCogUiDefinition, PostCogUserCustomization } from '@postcog/schemas';
import musicStudio from './music-studio.ui.json';
import musicStudioUser from './music-studio.default-user.json';
import defaultDark from './postcog-default-dark.theme.json';
import defaultLight from './postcog-default-light.theme.json';
import highContrast from './postcog-high-contrast.theme.json';
import oceanStudio from './postcog-ocean-studio.theme.json';

export const musicStudioUi = musicStudio as unknown as PostCogUiDefinition;
export const musicStudioUiJson = JSON.stringify(musicStudio);
export const musicStudioUserCustomization = musicStudioUser as unknown as PostCogUserCustomization;

export const shippedThemes: PostCogThemeDefinition[] = [defaultLight, defaultDark, highContrast, oceanStudio].map(
  (t) => t as unknown as PostCogThemeDefinition
);
export const themeCatalog: Record<string, PostCogThemeDefinition> = Object.fromEntries(shippedThemes.map((t) => [t.id, t]));
