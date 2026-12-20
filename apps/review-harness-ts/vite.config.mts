import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import './src/pro.ts';
export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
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
  build: { outDir: '.cache/dist' },
});
