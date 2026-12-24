import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';
import { workspaceExportsResolver } from '@pkgs/vite-exports-server-ts/workspace';
import { compileDesignSystem } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import { linguiMacro } from '@pkgs/vite-workspace-resolver-server-ts/lingui-macro';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const repoRoot = findWorkspaceRoot(import.meta.dirname);
const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

export default defineConfig({
  root: resolve(repoRoot, 'libs/numberlink-harness-ts/tests/android'),
  plugins: [
    workspaceExportsResolver({ repoRoot }),
    linguiMacro({ descriptorFields: 'all', linguiConfig }),
    compileDesignSystem(),
    solid(),
  ],
  build: {
    outDir: resolve(repoRoot, 'apps/product-client-ts/dist-mobile'),
    emptyOutDir: true,
  },
});
