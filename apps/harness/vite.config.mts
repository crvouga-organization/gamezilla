// @io-wall-ok process environment
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { brandHtmlPlugin } from '@product/brand-shared/brand-html';
import { getConfig } from '@lingui/conf';
import { sqliteWebAssets } from '@platform/sql-client-sqlite-web-server/sqlite-web-assets';
import {
  DEFAULT_WORKSPACE_SCOPES,
  workspaceExportsResolver,
} from '@platform/vite-exports-server/workspace';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@platform/vite-workspace-resolver-server/design-system-plugins';
import { linguiMacro } from '@platform/vite-workspace-resolver-server/lingui-macro';
import { workspaceWatchOptions } from '@platform/vite-workspace-resolver-server/workspace-watch';
import solid from '@solidjs/vite-plugin';
import { defineConfig, type PluginOption } from 'vite';

const harnessDir = import.meta.dirname;
const repoRoot = resolve(harnessDir, '../..');
const publicDir = resolve(harnessDir, 'public');

const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

const DEV_PORT = Number(process.env['VITE_PORT'] ?? 5174);

function git(args: readonly string[]): string {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function servedBuildEnv(): void {
  process.env['VITE_API_URL'] ??= `http://localhost:${String(DEV_PORT)}`;
  process.env['VITE_COMMIT_HASH'] ??= git(['rev-parse', 'HEAD']);
  process.env['VITE_COMMIT_DATE'] ??= git(['log', '-1', '--format=%cI']);
}

const designSystem = designSystemViteSetup({
  repoRoot,
  subject: 'harness',
});

export default defineConfig(({ mode }) => {
  servedBuildEnv();
  const plugins: PluginOption[] = [
    ...designSystem.plugins,
    brandHtmlPlugin(),
    workspaceExportsResolver({ repoRoot, scopes: DEFAULT_WORKSPACE_SCOPES }),
    sqliteWebAssets({
      repoRoot,
      sqlWorkersDir: resolve(publicDir, 'sql-workers'),
      sqliteWasmDir: resolve(publicDir, 'generated/sqlite-wasm'),
    }),
    compileDesignSystem(),
    linguiMacro({ descriptorFields: 'all', linguiConfig }),
    solid(),
  ];
  return {
    root: harnessDir,
    publicDir,
    envPrefix: ['VITE_'],
    plugins,
    define: {
      ...designSystem.define,
      'import.meta.env.MODE': JSON.stringify(mode),
    },
    server: {
      port: DEV_PORT,
      strictPort: true,
      watch: workspaceWatchOptions(),
    },
    worker: {
      format: 'es',
    },
    optimizeDeps: {
      exclude: ['@sqlite.org/sqlite-wasm', '@ui-sdk/core'],
    },
  };
});
