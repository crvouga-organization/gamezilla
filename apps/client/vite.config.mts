// @io-wall-ok environment

import { resolve } from 'node:path';
import { getConfig } from '@lingui/conf';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { awaitGenerated } from '@platform/generated-imports-server/await-generated';
import {
  sqliteTransactionProgram,
  sqliteWebAssets,
} from '@platform/sql-client-sqlite-web-server/sqlite-web-assets';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import {
  CLIENT_BOOT_ENTRIES,
  CLIENT_STAGES,
  clientOpeningGroups,
  DEFERRED_SCREEN_ENTRIES,
  START_ENTRIES,
} from '@product/app-shell-client/game-chunks';
import { artifactProtection } from '@product/app-shell-vite-server/artifact-protection';
import { compactDesignTokens } from '@product/app-shell-vite-server/compact-design-tokens';
import { compileWhileDownloading } from '@product/app-shell-vite-server/compile-while-downloading';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@product/app-shell-vite-server/design-system-plugins';
import { devFastReload } from '@product/app-shell-vite-server/dev-fast-reload';
import { linguiMacro } from '@product/app-shell-vite-server/lingui-macro';
import {
  offlinePlay,
  openingAssets,
} from '@product/app-shell-vite-server/offline-play';
import { openingChunks } from '@product/app-shell-vite-server/opening-chunks';
import { runFilesInTurns } from '@product/app-shell-vite-server/run-files-in-turns';
import { skipLoadedPreloads } from '@product/app-shell-vite-server/skip-loaded-preloads';
import { stageDynamicEntry } from '@product/app-shell-vite-server/stage-dynamic-entry';
import { workspaceWatchOptions } from '@product/app-shell-vite-server/workspace-watch';
import { feedbackDevPlugin } from '@product/feedback-server/vite';
import { brandHtmlPlugin } from '@product/product-brand-shared/brand-html';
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
  configPath: resolve(repoRoot, 'lingui.config.ts'),
});

const DEV_PORT = 8081;

const mobileBootEntries = [
  '/apps/client/src/wall-capacitor.ts',
  ...CLIENT_BOOT_ENTRIES,
];

function productPlugins(
  analyze: boolean,
  designSystem: ReturnType<typeof designSystemViteSetup>,
  installed: boolean
): PluginOption[] {
  const bootEntries = installed ? mobileBootEntries : CLIENT_BOOT_ENTRIES;
  const plugins: PluginOption[] = [
    awaitGenerated(/\/locales\/en\/messages$/, process.env['MESSAGES_OUTCOME']),
    compactDesignTokens(),
    openingAssets(),
    ...designSystem.plugins,
    brandHtmlPlugin(),
    compileWhileDownloading(['/apps/client/src/main.tsx', ...START_ENTRIES]),
    artifactProtection(),
    feedbackDevPlugin({ repoRoot }),
    devFastReload({ preloadEntry: '/src/main.tsx' }),
    workspaceExportsResolver({ repoRoot }),
    skipLoadedPreloads(),
    runFilesInTurns(),
    stageDynamicEntry('/src/main.tsx', installed ? bootEntries : [], {
      ...CLIENT_STAGES,
      returning: CLIENT_BOOT_ENTRIES,
    }),
    openingChunks({
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups,
      bootEntries: [...bootEntries, ...DEFERRED_SCREEN_ENTRIES],
    }),
    sqliteTransactionProgram({
      repoRoot,
      sqlWorkersDir: resolve(clientDir, 'public/sql-workers'),
      entry: resolve(
        repoRoot,
        'product/app-shell/app-shell-client/src/sqlite-program.ts'
      ),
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
        '../../product/feedback/feedback-client/src/wall.ts',
        ...designSystem.warmup,
        '../../product/app-shell/app-shell-shared/src/app-subs.ts',
        '../../product/spaces/spaces-client/src/spaces-screen.tsx',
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
      resolve(repoRoot, 'product/app-shell/app-shell-shared/src/app-subs.ts'),
      resolve(
        repoRoot,
        'product/app-shell/app-shell-client/src/app-sub-clients.ts'
      ),
      resolve(
        repoRoot,
        'product/app-shell/app-root-client/src/boot-browser-observability.ts'
      ),
      resolve(repoRoot, 'product/spaces/spaces-client/src/spaces-screen.tsx'),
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
  const plugins = productPlugins(analyze, designSystem, mode === 'mobile');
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
      plugins: () => [workspaceExportsResolver({ repoRoot })],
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
