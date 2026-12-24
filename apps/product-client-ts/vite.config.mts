// @io-wall-ok environment

import { resolve } from 'node:path';
import { brandHtmlPlugin } from '@libs/product-brand-shared-ts/brand-html';
import {
  CLIENT_BOOT_ENTRIES,
  CLIENT_STAGES,
  clientOpeningGroups,
  DEFERRED_SCREEN_ENTRIES,
} from '@libs/runtime-client-ts/game-chunks';
import { getConfig } from '@lingui/conf';
import { feedbackDevPlugin } from '@pkgs/feedback-server-ts/vite';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';
import { sqliteWebAssets } from '@pkgs/sql-client-sqlite-web-server-ts/sqlite-web-assets';
import { workspaceExportsResolver } from '@pkgs/vite-exports-server-ts/workspace';
import { artifactProtection } from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import { compactDesignTokens } from '@pkgs/vite-workspace-resolver-server-ts/compact-design-tokens';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import { devFastReload } from '@pkgs/vite-workspace-resolver-server-ts/dev-fast-reload';
import { linguiMacro } from '@pkgs/vite-workspace-resolver-server-ts/lingui-macro';
import { offlinePlay } from '@pkgs/vite-workspace-resolver-server-ts/offline-play';
import { openingChunks } from '@pkgs/vite-workspace-resolver-server-ts/opening-chunks';
import { splitIllustrations } from '@pkgs/vite-workspace-resolver-server-ts/split-illustrations';
import { stageDynamicEntry } from '@pkgs/vite-workspace-resolver-server-ts/stage-dynamic-entry';
import { workspaceWatchOptions } from '@pkgs/vite-workspace-resolver-server-ts/workspace-watch';
import solid from '@solidjs/vite-plugin';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, type PluginOption } from 'vite';

import { cachedLinguiMacro } from './scripts/cached-lingui-macro.ts';
import { mobileHtml } from './scripts/mobile-html.mts';

const clientDir = import.meta.dirname;
const repoRoot = findWorkspaceRoot(clientDir);
const ownerOf = workspaceOwner(readWorkspaces(repoRoot), repoRoot);
function isPlatform(id: string): boolean {
  const owner = ownerOf(id.split('?')[0] ?? id);
  return owner !== undefined && workspaceTier(owner) === 'platform';
}
const openingGroups = clientOpeningGroups(isPlatform, (id) => {
  const owner = ownerOf(id.split('?')[0] ?? id);
  return (
    owner !== undefined &&
    workspaceTier(owner) === 'platform' &&
    workspaceCategory(owner) === 'shared'
  );
});

const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

const DEV_PORT = 8081;

const mobileBootEntries = [
  '/apps/product-client-ts/src/wall-capacitor.ts',
  ...CLIENT_BOOT_ENTRIES,
];

function productPlugins(
  analyze: boolean,
  designSystem: ReturnType<typeof designSystemViteSetup>,
  bootEntries: readonly string[]
): PluginOption[] {
  const plugins: PluginOption[] = [
    compactDesignTokens(),
    splitIllustrations(),
    ...designSystem.plugins,
    brandHtmlPlugin(),
    artifactProtection(),
    feedbackDevPlugin({ repoRoot }),
    devFastReload({ preloadEntry: '/src/main.tsx' }),
    workspaceExportsResolver({ repoRoot }),
    stageDynamicEntry('/src/main.tsx', bootEntries, CLIENT_STAGES),
    openingChunks({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups,
      bootEntries: [...bootEntries, ...DEFERRED_SCREEN_ENTRIES],
    }),
    sqliteWebAssets({
      repoRoot,
      sqlWorkersDir: resolve(clientDir, 'public/sql-workers'),
    }),
    compileDesignSystem(),
    cachedLinguiMacro(
      linguiMacro({ descriptorFields: 'all', linguiConfig }),
      process.env['LINGUI_MACRO_CACHE_DIR']
    ),
    solid(),
  ];
  if (analyze) {
    plugins.push(
      visualizer({
        filename: resolve(clientDir, 'dist/.stats.html'),
        gzipSize: true,
        brotliSize: false,
        template: 'treemap',
      })
    );
  }
  return plugins;
}

function productServer(designSystem: ReturnType<typeof designSystemViteSetup>) {
  return {
    port: DEV_PORT,
    strictPort: true,
    watch: workspaceWatchOptions(),
    warmup: {
      clientFiles: [
        './src/root.ts',
        './src/main.tsx',
        '../../pkgs/feedback-client-ts/src/wall.ts',
        ...designSystem.warmup,
        '../../libs/runtime-shared-ts/src/app-subs.ts',
        '../../libs/spaces-client-ts/src/spaces-screen.tsx',
      ],
    },
  };
}

function productOptimizeDeps() {
  return {
    entries: [
      'index.html',
      'src/root.ts',
      'src/main.tsx',
      resolve(repoRoot, 'libs/runtime-shared-ts/src/app-subs.ts'),
      resolve(repoRoot, 'libs/runtime-client-ts/src/app-sub-clients.ts'),
      resolve(
        repoRoot,
        'libs/app-root-client-ts/src/boot-browser-observability.ts'
      ),
      resolve(repoRoot, 'libs/spaces-client-ts/src/spaces-screen.tsx'),
    ],
    exclude: ['@sqlite.org/sqlite-wasm', '@ui-sdk/core'],
  };
}

export default defineConfig(({ mode }) => {
  const analyze = process.env['ANALYZE'] === '1';
  const designSystem = designSystemViteSetup({
    repoRoot,
    subject: mode === 'mobile' ? 'installed' : 'application',
  });
  const plugins = productPlugins(
    analyze,
    designSystem,
    mode === 'mobile' ? mobileBootEntries : CLIENT_BOOT_ENTRIES
  );
  if (mode !== 'mobile')
    plugins.push(offlinePlay(resolve(clientDir, 'public')));
  if (mode === 'mobile') {
    plugins.push(mobileHtml(process.env['VITE_API_URL']));
  }
  return {
    root: clientDir,
    publicDir: resolve(clientDir, 'public'),
    envPrefix: ['VITE_'],
    plugins,
    define: {
      ...designSystem.define,
      'import.meta.env.MODE': JSON.stringify(mode),
    },
    server: productServer(designSystem),
    preview: {
      port: DEV_PORT,
      strictPort: true,
    },
    resolve: {
      dedupe: ['solid-js', '@solidjs/web', '@lingui/core'],
    },
    worker: {
      format: 'es',
    },
    optimizeDeps: productOptimizeDeps(),
    build: {
      target: 'es2022',
      outDir: resolve(clientDir, mode === 'mobile' ? 'dist-mobile' : 'dist'),
      emptyOutDir: true,
      manifest: true,
      sourcemap: false,
      cssCodeSplit: true,
      assetsInlineLimit: 0,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 2600,
    },
  };
});
