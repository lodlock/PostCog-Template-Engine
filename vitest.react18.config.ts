import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Re-runs the renderer suites against React 18.3.1 (lower end of the peer range).
// Prepare with: node scripts/install-react18-compat.cjs
const compat = path.resolve(__dirname, '.compat/react18/node_modules');

export default defineConfig({
  define: {
    IS_REACT_ACT_ENVIRONMENT: true,
  },
  resolve: {
    alias: [
      { find: /^react$/, replacement: path.join(compat, 'react/index.js') },
      { find: /^react\/jsx-runtime$/, replacement: path.join(compat, 'react/jsx-runtime.js') },
      { find: /^react\/jsx-dev-runtime$/, replacement: path.join(compat, 'react/jsx-dev-runtime.js') },
      { find: /^react-test-renderer$/, replacement: path.join(compat, 'react-test-renderer/index.js') },
      { find: 'react-native', replacement: path.resolve(__dirname, 'tests/helpers/react-native-test-shim.tsx') },
      { find: '@postcog/schemas', replacement: path.resolve(__dirname, 'packages/schemas/src/index.ts') },
      { find: '@postcog/core', replacement: path.resolve(__dirname, 'packages/core/src/index.ts') },
      { find: '@postcog/components-react-native', replacement: path.resolve(__dirname, 'packages/components-react-native/src/index.ts') },
      { find: '@postcog/renderer-react-native', replacement: path.resolve(__dirname, 'packages/renderer-react-native/src/index.ts') },
      { find: '@postcog/example-standalone-demo', replacement: path.resolve(__dirname, 'examples/standalone-demo/src/index.ts') },
      { find: '@postcog/example-hosted-module-demo', replacement: path.resolve(__dirname, 'examples/hosted-module-demo/src/index.ts') },
    ],
  },
  test: {
    environment: 'node',
    setupFiles: [path.resolve(__dirname, 'tests/helpers/silence-known-warnings.ts')],
    include: ['tests/renderer-react-native.test.tsx', 'tests/standalone-and-hosted.test.tsx', 'tests/stage2/**/*.test.tsx', 'tests/stage3/**/*.test.tsx', 'tests/audit/renderer.audit.tsx'],
    server: { deps: { inline: [/react/] } },
  },
});
