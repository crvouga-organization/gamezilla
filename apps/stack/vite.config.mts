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
import {
  hashedSqliteWorker,
  sqliteWebAssets,
} from '@pkgs/sql-client-sqlite-web-server-ts/sqlite-web-assets';
import { workspaceExportsResolver } from '@pkgs/vite-exports-server-ts/workspace';
import { artifactProtection } from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import { compactDesignTokens } from '@pkgs/vite-workspace-resolver-server-ts/compact-design-tokens';
import {
  compileDesignSystem,
  designSystemViteSetup,
} from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import { devFastReload } from '@pkgs/vite-workspace-resolver-server-ts/dev-fast-reload';
import { freshLandingHtml } from '@pkgs/vite-workspace-resolver-server-ts/fresh-landing';
import { linguiMacro } from '@pkgs/vite-workspace-resolver-server-ts/lingui-macro';
import { offlinePlay } from '@pkgs/vite-workspace-resolver-server-ts/offline-play';
import { openingChunks } from '@pkgs/vite-workspace-resolver-server-ts/opening-chunks';
import { splitIllustrations } from '@pkgs/vite-workspace-resolver-server-ts/split-illustrations';
import { stageDynamicEntry } from '@pkgs/vite-workspace-resolver-server-ts/stage-dynamic-entry';
import { workspaceWatchOptions } from '@pkgs/vite-workspace-resolver-server-ts/workspace-watch';
import solid from '@solidjs/vite-plugin';
import { defineConfig, type Plugin, type PluginOption } from 'vite';
import { cachedLinguiMacro } from './scripts/cached-lingui-macro.ts';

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
  configPath: resolve(repoRoot, 'lingui.solid.config.ts'),
});

const DEV_PORT = Number(process.env['VITE_PORT'] ?? 5173);

const FROZEN = process.env['PRODUCT_DEV_FROZEN'] === '1';

const designSystem = designSystemViteSetup({
  repoRoot,
  subject: 'site',
});

const BOOT_LEAF_ENTRIES: readonly string[] = [
  '/a11y-shared-ts/src/accessible-name.ts',
  '/a11y-shared-ts/src/roles.ts',
  '/object-store-opfs-shared-ts/src/impl-cache-api.ts',
  '/object-store-root-shared-ts/src/impl-in-memory.ts',
  '/ui-root-client-ts/src/icons.ts',
  '/feedback-shared-ts/src/context.ts',
  '/product-identity-shared-ts/src/technical-names.ts',
  '/app-root-client-ts/src/local-db-boot-marker.ts',
  '/app-root-client-ts/src/wall-offline-network.ts',
  '/app-root-client-ts/src/wall-startup.ts',
];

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
            '@libs/app-root-client-ts/public-documents'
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

function devPlugins(): PluginOption[] {
  return [
    compactDesignTokens(),
    splitIllustrations(),
    ...designSystem.plugins,
    brandHtmlPlugin(),
    publicDocumentsDev(),
    artifactProtection(),
    offlinePlay(publicDir),
    feedbackDevPlugin({ repoRoot }),
    devFastReload({ preloadEntry: '/src/main.tsx' }),
    workspaceExportsResolver({ repoRoot }),
    stageDynamicEntry('/src/main.tsx', [], CLIENT_STAGES),
    openingChunks({
      bootEntries: [
        ...BOOT_LEAF_ENTRIES,
        '/ui-semantic-client-ts/src/semantic-page.tsx',
        '/app-root-client-ts/src/wall-client-env.ts',
        '/runtime-client-ts/src/app-sub-clients.ts',
        '/src/full-browser-runtime.tsx',
        ...CLIENT_BOOT_ENTRIES,
      ],
      deferredEntries: DEFERRED_SCREEN_ENTRIES.filter(
        (entry) => !BOOT_LEAF_ENTRIES.includes(entry)
      ),
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups,
    }),
    sqliteWebAssets({
      repoRoot,
      sqlWorkersDir: resolve(publicDir, 'sql-workers'),
      sqliteWasmDir: resolve(publicDir, 'generated/sqlite-wasm'),
    }),
    hashedSqliteWorker({
      repoRoot,
      sqlWorkersDir: resolve(publicDir, 'sql-workers'),
    }),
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
              '../../pkgs/feedback-client-ts/src/wall.ts',
              ...designSystem.warmup,
              '../../libs/runtime-shared-ts/src/app-subs.ts',
              '../../libs/spaces-client-ts/src/spaces-screen.tsx',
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
  },
  optimizeDeps: {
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
