import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import { compileDesignSystem } from '@product/app-shell-vite-server/design-system-plugins';
import { linguiMacro } from '@product/app-shell-vite-server/lingui-macro';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const repoRoot = findWorkspaceRoot(import.meta.dirname);
export default defineConfig({
  root: resolve(import.meta.dirname, 'src'),
  optimizeDeps: { exclude: ['@ui-sdk/core'] },
  plugins: [
    workspaceExportsResolver({ repoRoot }),
    compileDesignSystem(),
    linguiMacro({
      descriptorFields: 'all',
      linguiConfig: getConfig({
        configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
      }),
    }),
    solid(),
  ],
  define: { 'import.meta.env.VITE_TEST_HOOKS': '"1"' },
  build: {
    outDir: resolve(import.meta.dirname, '.cache/browser-app'),
    emptyOutDir: true,
  },
});
