import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Runs the Android harness's host code (navigation, Back, dispatch, fixtures) against the PTE
// sources, with native modules replaced by shims. Separate from the main suite because the
// harness is not a workspace and has its own node_modules.
const root = (p: string) => path.resolve(__dirname, p);
const shims = root('tests/helpers/harness-native-shims.tsx');

export default defineConfig({
  define: { IS_REACT_ACT_ENVIRONMENT: true },
  esbuild: { jsx: 'automatic', tsconfigRaw: {} },
  resolve: {
    dedupe: ['react', 'react-test-renderer'],
    alias: [
      { find: /^react-native$/, replacement: shims },
      { find: /^react-native-safe-area-context$/, replacement: shims },
      { find: /^expo-sqlite$/, replacement: shims },
      ...['schemas', 'core', 'persistence', 'components-react-native', 'renderer-react-native'].map((name) => ({
        find: new RegExp(`^@postcog/${name}$`),
        replacement: root(`packages/${name}/src/index.ts`),
      })),
    ],
  },
  test: {
    environment: 'node',
    setupFiles: [root('tests/helpers/silence-known-warnings.ts')],
    include: ['tests/harness/**/*.harness.tsx'],
  },
});
