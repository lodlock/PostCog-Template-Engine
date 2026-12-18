import path from 'node:path';
import { defineConfig } from 'vitest/config';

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
      '@postcog/example-standalone-demo': path.resolve(__dirname, 'examples/standalone-demo/src/index.ts'),
      '@postcog/example-hosted-module-demo': path.resolve(__dirname, 'examples/hosted-module-demo/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: [path.resolve(__dirname, 'tests/helpers/silence-known-warnings.ts')],
    // The audit suite became fully green in Stage 2 and now runs with the main suite as
    // regression coverage (it can still be run alone with npm run test:audit).
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'tests/audit/**/*.audit.ts', 'tests/audit/**/*.audit.tsx'],
  },
});
