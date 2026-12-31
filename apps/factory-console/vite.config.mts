import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import './src/pro.ts';

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      'motion/react': resolve(
        import.meta.dirname,
        'node_modules/motion/dist/es/react.mjs'
      ),
      'motion/react-m': resolve(
        import.meta.dirname,
        'node_modules/motion/dist/es/react-m.mjs'
      ),
      motion: resolve(
        import.meta.dirname,
        'node_modules/motion/dist/es/index.mjs'
      ),
    },
    preserveSymlinks: false,
    dedupe: [
      '@heroui/styles',
      'tailwind-variants',
      'tailwind-merge',
      '@internationalized/date',
      'react',
      'react-dom',
      'react-aria-components',
      'react-aria',
      'react-stately',
      '@react-aria/utils',
      '@heroui/react',
    ],
  },
  server: { proxy: { '/api': 'http://127.0.0.1:4173' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:4173' } },
  build: { outDir: '.cache/dist' },
});
