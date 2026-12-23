// @io-wall-ok environment
import { resolve } from 'node:path';
import { brandHtmlPlugin } from '@product/brand-shared/brand-html';
import {
  CLIENT_BOOT_ENTRIES,
  CLIENT_OPENING_GROUPS,
  CLIENT_STAGES,
  DEFERRED_SCREEN_ENTRIES,
} from '@product/runtime-client/game-chunks';
import { getConfig } from '@lingui/conf';
import { feedbackDevPlugin } from '@platform/feedback-server/vite';
import { sqliteWebAssets } from '@platform/sql-client-sqlite-web-server/sqlite-web-assets';
import {
  DEFAULT_WORKSPACE_SCOPES,
  workspaceExportsResolver,
} from '@platform/vite-exports-server/workspace';
import { artifactProtection } from '@platform/vite-workspace-resolver-server/artifact-protection';
import { compactDesignTokens } from '@platform/vite-workspace-resolver-server/compact-design-tokens';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@platform/vite-workspace-resolver-server/design-system-plugins';
import { devFastReload } from '@platform/vite-workspace-resolver-server/dev-fast-reload';
import { linguiMacro } from '@platform/vite-workspace-resolver-server/lingui-macro';
import { offlinePlay } from '@platform/vite-workspace-resolver-server/offline-play';
import { openingChunks } from '@platform/vite-workspace-resolver-server/opening-chunks';
import { splitIllustrations } from '@platform/vite-workspace-resolver-server/split-illustrations';
import { stageDynamicEntry } from '@platform/vite-workspace-resolver-server/stage-dynamic-entry';
import { workspaceWatchOptions } from '@platform/vite-workspace-resolver-server/workspace-watch';
import solid from '@solidjs/vite-plugin';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, type PluginOption } from 'vite';

import { cachedLinguiMacro } from './scripts/cached-lingui-macro.ts';
import { mobileHtml } from './scripts/mobile-html.mts';

const clientDir = import.meta.dirname;
const repoRoot = resolve(clientDir, '../..');

const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

const DEV_PORT = 8081;

const mobileBootEntries = [
  '/product-client/src/wall-capacitor.ts',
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
    workspaceExportsResolver({ repoRoot, scopes: DEFAULT_WORKSPACE_SCOPES }),
    stageDynamicEntry('/src/main.tsx', bootEntries, CLIENT_STAGES),
    openingChunks({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups: CLIENT_OPENING_GROUPS,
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
        '../../platform/feedback-client/src/wall.ts',
        ...designSystem.warmup,
        '../../product/runtime-shared/src/app-subs.ts',
        '../../product/spaces-client/src/spaces-screen.tsx',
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
      resolve(repoRoot, 'product/runtime-shared/src/app-subs.ts'),
      resolve(repoRoot, 'product/runtime-client/src/app-sub-clients.ts'),
      resolve(
        repoRoot,
        'product/app-client/src/boot-browser-observability.ts'
      ),
      resolve(repoRoot, 'product/spaces-client/src/spaces-screen.tsx'),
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
