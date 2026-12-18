import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  resolve: {
    alias: {
      'react-native': 'react-native-web',
      '@postcog/schemas': path.resolve(__dirname, '../../packages/schemas/src/index.ts'),
      '@postcog/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@postcog/components-react-native': path.resolve(
        __dirname,
        '../../packages/components-react-native/src/index.ts'
      ),
      '@postcog/renderer-react-native': path.resolve(
        __dirname,
        '../../packages/renderer-react-native/src/index.ts'
      ),
      '@postcog/example-standalone-demo': path.resolve(
        __dirname,
        '../standalone-demo/src/index.ts'
      ),
      '@postcog/example-hosted-module-demo': path.resolve(
        __dirname,
        '../hosted-module-demo/src/index.ts'
      ),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
});
