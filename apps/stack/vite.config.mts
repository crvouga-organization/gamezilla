// @io-wall-ok environment

import { resolve } from 'node:path';
import { cachedLinguiMacro } from '@apps/client/cached-lingui-macro';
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
  hashedSqliteWorker,
  sqliteTransactionProgram,
  sqliteWebAssets,
} from '@platform/sql-client-sqlite-web-server/sqlite-web-assets';
import { steadyChunkNames } from '@platform/vite-exports-server/steady-chunk-names';
import { workspaceExportsResolver } from '@platform/vite-exports-server/workspace';
import {
  CLIENT_BOOT_ENTRIES,
  CLIENT_STAGES,
  clientOpeningGroups,
  DEFERRED_SCREEN_ENTRIES,
  FULL_APP_PARTS,
  START_ENTRIES,
} from '@product/app-shell-client/game-chunks';
import { artifactProtection } from '@product/app-shell-vite-server/artifact-protection';
import { compactDesignTokens } from '@product/app-shell-vite-server/compact-design-tokens';
import { compileWhileDownloading } from '@product/app-shell-vite-server/compile-while-downloading';
import { crashMaps } from '@product/app-shell-vite-server/crash-maps';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@product/app-shell-vite-server/design-system-plugins';
import { devFastReload } from '@product/app-shell-vite-server/dev-fast-reload';
import { freshLandingHtml } from '@product/app-shell-vite-server/fresh-landing';
import { linguiMacro } from '@product/app-shell-vite-server/lingui-macro';
import {
  offlinePlay,
  openingAssets,
} from '@product/app-shell-vite-server/offline-play';
import { openingChunks } from '@product/app-shell-vite-server/opening-chunks';
import { releaseSignal } from '@product/app-shell-vite-server/release-signal';
import {
  filesArriveFirst,
  runFilesInTurns,
} from '@product/app-shell-vite-server/run-files-in-turns';
import { skipLoadedPreloads } from '@product/app-shell-vite-server/skip-loaded-preloads';
import { stageDynamicEntry } from '@product/app-shell-vite-server/stage-dynamic-entry';
import { workspaceWatchOptions } from '@product/app-shell-vite-server/workspace-watch';
import { feedbackDevPlugin } from '@product/feedback-server/vite';
import { brandHtmlPlugin } from '@product/product-brand-shared/brand-html';
import solid from '@solidjs/vite-plugin';
import { defineConfig, type Plugin, type PluginOption } from 'vite';
import { compactSql } from './scripts/compact-sql-indentation.ts';
import { zodWithoutJsonSchemas } from './scripts/zod-without-json-schemas.ts';

const consoleDir = import.meta.dirname;
const repoRoot = findWorkspaceRoot(consoleDir);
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
const publicDir = resolve(
  consoleDir,
  process.env['PRODUCT_PUBLIC_DIR'] ?? 'public'
);

const linguiConfig = getConfig({
  configPath: resolve(repoRoot, 'lingui.config.ts'),
});

const DEV_PORT = Number(process.env['VITE_PORT'] ?? 5173);

const FROZEN = process.env['PRODUCT_DEV_FROZEN'] === '1';

const designSystem = designSystemViteSetup({
  repoRoot,
  subject: 'site',
});

const BOOT_LEAF_ENTRIES: readonly string[] = [
  '/a11y-shared/src/accessible-name.ts',
  '/a11y-shared/src/roles.ts',
  '/object-store-opfs-shared/src/impl-cache-api.ts',
  '/object-store-shared/src/impl-in-memory.ts',
  '/ui-client/src/icons.ts',
  '/feedback-shared/src/context.ts',
  '/product-identity-shared/src/technical-names.ts',
  '/app-root-client/src/local-db-boot-marker.ts',
  '/app-root-client/src/wall-offline-network.ts',
  '/app-root-client/src/wall-startup.ts',
];

const DEFERRED_ENTRIES = DEFERRED_SCREEN_ENTRIES.filter(
  (entry) => typeof entry !== 'string' || !BOOT_LEAF_ENTRIES.includes(entry)
);

function publicDocumentsDev(): Plugin {
  return {
    name: 'public-documents-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0];
        if (!path || !/^\/(privacy|terms|delete-account)$/.test(path))
          return next();
        try {
          const mod = await server.ssrLoadModule(
            '@product/app-root-client/public-documents'
          );
          const render: unknown = mod['publicDocuments'];
          if (typeof render !== 'function')
            throw new Error('Missing public documents');
          const pages: unknown = render();
          if (!pages || typeof pages !== 'object')
            throw new Error('Missing public pages');
          const html: unknown = Reflect.get(pages, path.slice(1) + '.html');
          if (typeof html !== 'string') throw new Error('Missing public page');
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.end(html);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

function sqlitePlugins(): PluginOption[] {
  const sqlWorkersDir = resolve(publicDir, 'sql-workers');
  return [
    sqliteTransactionProgram({
      repoRoot,
      sqlWorkersDir,
      entry: resolve(
        repoRoot,
        'product/app-shell/app-shell-client/src/sqlite-program.ts'
      ),
    }),
    sqliteWebAssets({
      repoRoot,
      sqlWorkersDir,
      sqliteWasmDir: resolve(publicDir, 'generated/sqlite-wasm'),
    }),
    hashedSqliteWorker({ repoRoot, sqlWorkersDir }),
  ];
}

const START_FILES = [
  '/apps/stack/src/main.tsx',
  '/apps/stack/src/boot.ts',
  '/apps/stack/src/full-browser-runtime.tsx',
  ...START_ENTRIES,
];

const OPENING_FILES = [
  ...BOOT_LEAF_ENTRIES,
  '/ui-semantic-client/src/semantic-page.tsx',
  '/app-root-client/src/wall-client-env.ts',
  ...FULL_APP_PARTS,
  '/app-shell-client/src/app-sub-clients.ts',
  '/src/full-browser-runtime.tsx',
  ...CLIENT_BOOT_ENTRIES,
];

const WEB_STAGES = {
  ...CLIENT_STAGES,
  landing: [
    '/apps/stack/src/boot.ts',
    '/apps/stack/src/main.tsx',
    '/apps/stack/src/full-browser-runtime.tsx',
    ...CLIENT_BOOT_ENTRIES,
  ],
};

function devPlugins(): PluginOption[] {
  return [
    awaitGenerated(/\/locales\/en\/messages$/, process.env['MESSAGES_OUTCOME']),
    compactDesignTokens(),
    compactSql(),
    openingAssets(),
    ...designSystem.plugins,
    brandHtmlPlugin(),
    publicDocumentsDev(),
    zodWithoutJsonSchemas(),
    steadyChunkNames(),
    compileWhileDownloading(START_FILES),
    releaseSignal(process.env),
    ...crashMaps({ mapsDir: process.env['CRASH_MAPS_DIR'], repoRoot }),
    artifactProtection(),
    offlinePlay(publicDir),
    feedbackDevPlugin({ repoRoot }),
    devFastReload({ preloadEntry: '/src/main.tsx' }),
    workspaceExportsResolver({ repoRoot }),
    skipLoadedPreloads(),
    filesArriveFirst(),
    runFilesInTurns(),
    stageDynamicEntry('/src/main.tsx', [], WEB_STAGES),
    openingChunks({
      bootEntries: OPENING_FILES,
      isolatedEntries: [
        {
          name: 'screen-icons',
          entries: [
            '/platform/ui/ui-client/src/editing-icons.ts',
            '/platform/ui/ui-client/src/file-icons.ts',
            '/platform/ui/ui-client/src/playback-icons.ts',
            '/platform/ui/ui-client/src/preference-icons.ts',
          ],
        },
      ],
      deferredEntries: DEFERRED_ENTRIES,
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups,
    }),
    ...sqlitePlugins(),
    compileDesignSystem(),
    cachedLinguiMacro(
      linguiMacro({ descriptorFields: 'all', linguiConfig }),
      process.env['LINGUI_MACRO_CACHE_DIR']
    ),
    solid(),
    freshLandingHtml({
      repoRoot,
      preload: resolve(consoleDir, 'scripts/fresh-landing-css-preload.ts'),
      entry: resolve(consoleDir, 'src/print-fresh-landing.ts'),
      env: process.env,
    }),
  ];
}

function devServer() {
  const target = process.env['LOCAL_API_PROXY'];
  return {
    port: DEV_PORT,
    strictPort: true,
    watch: workspaceWatchOptions(),
    ...(target
      ? { proxy: { '/api/': { target, ws: true, changeOrigin: true } } }
      : {}),
    warmup:
      process.env['LOCALHOST_STACK'] === '1'
        ? { clientFiles: ['./src/root.ts'] }
        : {
            clientFiles: [
              './src/root.ts',
              './src/main.tsx',
              '../../product/feedback/feedback-client/src/wall.ts',
              ...designSystem.warmup,
              '../../product/app-shell/app-shell-shared/src/app-subs.ts',
              '../../product/spaces/spaces-client/src/spaces-screen.tsx',
            ],
          },
    ...(FROZEN ? { hmr: false, watch: null } : {}),
  };
}

export default defineConfig(({ mode }) => ({
  root: consoleDir,
  publicDir,
  envPrefix: ['VITE_'],
  plugins: devPlugins(),
  define: {
    ...designSystem.define,
    'import.meta.env.MODE': JSON.stringify(mode),
  },
  server: devServer(),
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
  optimizeDeps: {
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
  },
  build: {
    target: 'es2022',
    outDir: resolve(consoleDir, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: true,
    assetsInlineLimit: 0,
    reportCompressedSize: false,
  },
}));
