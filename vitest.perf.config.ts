import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Measurement-only suite (before/after numbers). Not part of `npm test`.
export default defineConfig({
  define: {
    IS_REACT_ACT_ENVIRONMENT: true,
  },
  resolve: {
    alias: {
      'react-native': path.resolve(__dirname, 'tests/helpers/react-native-test-shim.tsx'),
      '@postcog/schemas': path.resolve(__dirname, 'packages/schemas/src/index.ts'),
      '@postcog/persistence/testing': path.resolve(__dirname, 'packages/persistence/src/testing.ts'),
      '@postcog/persistence': path.resolve(__dirname, 'packages/persistence/src/index.ts'),
      '@postcog/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@postcog/components-react-native': path.resolve(__dirname, 'packages/components-react-native/src/index.ts'),
      '@postcog/renderer-react-native': path.resolve(__dirname, 'packages/renderer-react-native/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: [path.resolve(__dirname, 'tests/helpers/silence-known-warnings.ts')],
    include: ['tests/perf/**/*.perf.ts', 'tests/perf/**/*.perf.tsx'],
  },
});
