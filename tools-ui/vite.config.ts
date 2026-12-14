import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  envDir: false,
  publicDir: false,
  plugins: [tailwindcss()],
  build: {
    outDir: '.cache',
    rolldownOptions: {
      input: 'main.tsx',
      output: {
        entryFileNames: 'tools.js',
        assetFileNames: 'tools[extname]',
        codeSplitting: false,
      },
    },
  },
});
