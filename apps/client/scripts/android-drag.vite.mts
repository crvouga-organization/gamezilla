import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import { compileDesignSystem } from '@product/app-shell-vite-server/design-system-plugins';
import { linguiMacro } from '@product/app-shell-vite-server/lingui-macro';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const repoRoot = findWorkspaceRoot(import.meta.dirname);
const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

export default defineConfig({
  root: resolve(
    repoRoot,
    'product/games/numberlink/numberlink-harness/tests/android'
  ),
  plugins: [
    workspaceExportsResolver({ repoRoot }),
    linguiMacro({ descriptorFields: 'all', linguiConfig }),
    compileDesignSystem(),
    solid(),
  ],
  build: {
    outDir: resolve(repoRoot, 'apps/client/dist-mobile'),
    emptyOutDir: true,
  },
});
