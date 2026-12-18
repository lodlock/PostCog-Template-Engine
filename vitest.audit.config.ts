import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Independent audit suite (see docs/audit/AUDIT_TEST_RESULTS.md).
//
// Kept separate from `npm test` so that audit tests which intentionally fail
// (confirmed defects awaiting authorized remediation) are preserved without
// breaking the existing baseline suite. Audit files use the `.audit.ts(x)`
// suffix so the baseline `tests/**/*.test.ts(x)` glob never picks them up.
//
//   npx vitest run --config vitest.audit.config.ts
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
    include: ['tests/audit/**/*.audit.ts', 'tests/audit/**/*.audit.tsx'],
  },
});
