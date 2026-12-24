import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';
import { workspaceExportsResolver } from '@pkgs/vite-exports-server-ts/workspace';
import { compileDesignSystem } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import { linguiMacro } from '@pkgs/vite-workspace-resolver-server-ts/lingui-macro';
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
