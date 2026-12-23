import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import {
  DEFAULT_WORKSPACE_SCOPES,
  workspaceExportsResolver,
} from '@platform/vite-exports-server/workspace';
import { compileDesignSystem } from '@platform/vite-workspace-resolver-server/design-system-plugins';
import { linguiMacro } from '@platform/vite-workspace-resolver-server/lingui-macro';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const repoRoot = resolve(import.meta.dirname, '../../..');
const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

export default defineConfig({
  root: resolve(repoRoot, 'product/numberlink-harness/tests/android'),
  plugins: [
    workspaceExportsResolver({ repoRoot, scopes: DEFAULT_WORKSPACE_SCOPES }),
    linguiMacro({ descriptorFields: 'all', linguiConfig }),
    compileDesignSystem(),
    solid(),
  ],
  build: {
    outDir: resolve(repoRoot, 'apps/product-client/dist-mobile'),
    emptyOutDir: true,
  },
});
