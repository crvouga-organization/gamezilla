// @io-wall-ok environment
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { heroUiProDirectory } from './scripts/heroui-pro.ts';

const pro = heroUiProDirectory();
const motion = resolve(import.meta.dirname, 'node_modules/motion/dist/es');
const api = process.env['FACTORY_CONSOLE_API'] ?? 'http://127.0.0.1:4173';

export default defineConfig({
  plugins: [tailwindcss()],
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  resolve: {
    alias: [
      {
        find: /^@heroui-pro\/react\/css$/,
        replacement: `${pro}/dist/css/index.css`,
      },
      {
        find: /^@heroui-pro\/react\/([a-z-]+)$/,
        replacement: `${pro}/dist/components/$1/index.js`,
      },
      { find: /^motion\/react$/, replacement: `${motion}/react.mjs` },
      { find: /^motion\/react-m$/, replacement: `${motion}/react-m.mjs` },
      { find: /^motion$/, replacement: `${motion}/index.mjs` },
    ],
    dedupe: [
      '@heroui/react',
      '@heroui/styles',
      '@internationalized/date',
      '@react-aria/utils',
      'react',
      'react-aria',
      'react-aria-components',
      'react-dom',
      'react-stately',
      'tailwind-merge',
      'tailwind-variants',
    ],
  },
  server: { proxy: { '/api': api } },
  preview: { proxy: { '/api': api } },
  build: { outDir: '.cache/dist' },
});
