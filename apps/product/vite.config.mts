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
import {
  hashedSqliteWorker,
  sqliteWebAssets,
} from '@platform/sql-client-sqlite-web-server/sqlite-web-assets';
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
import { freshLandingHtml } from '@platform/vite-workspace-resolver-server/fresh-landing';
import { linguiMacro } from '@platform/vite-workspace-resolver-server/lingui-macro';
import { offlinePlay } from '@platform/vite-workspace-resolver-server/offline-play';
import { openingChunks } from '@platform/vite-workspace-resolver-server/opening-chunks';
import { splitIllustrations } from '@platform/vite-workspace-resolver-server/split-illustrations';
import { stageDynamicEntry } from '@platform/vite-workspace-resolver-server/stage-dynamic-entry';
import { workspaceWatchOptions } from '@platform/vite-workspace-resolver-server/workspace-watch';
import solid from '@solidjs/vite-plugin';
import { defineConfig, type Plugin, type PluginOption } from 'vite';
import { cachedLinguiMacro } from './scripts/cached-lingui-macro.ts';

const consoleDir = import.meta.dirname;
const repoRoot = resolve(consoleDir, '../..');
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
  '/a11y-shared/src/accessible-name.ts',
  '/a11y-shared/src/roles.ts',
  '/object-store-opfs-shared/src/impl-cache-api.ts',
  '/object-store-shared/src/impl-in-memory.ts',
  '/ui-client/src/icons.ts',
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
            '@product/app-client/public-documents'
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
    workspaceExportsResolver({ repoRoot, scopes: DEFAULT_WORKSPACE_SCOPES }),
    stageDynamicEntry('/src/main.tsx', [], CLIENT_STAGES),
    openingChunks({
      bootEntries: [
        ...BOOT_LEAF_ENTRIES,
        '/ui-semantic-client/src/semantic-page.tsx',
        '/app-client/src/wall-client-env.ts',
        '/runtime-client/src/app-sub-clients.ts',
        '/src/full-browser-runtime.tsx',
        ...CLIENT_BOOT_ENTRIES,
      ],
      deferredEntries: DEFERRED_SCREEN_ENTRIES.filter(
        (entry) => !BOOT_LEAF_ENTRIES.includes(entry)
      ),
      startup: '/src/root.ts',
      opening: '/src/main.tsx',
      openingGroups: CLIENT_OPENING_GROUPS,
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
              '../../platform/feedback-client/src/wall.ts',
              ...designSystem.warmup,
              '../../product/runtime-shared/src/app-subs.ts',
              '../../product/spaces-client/src/spaces-screen.tsx',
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
      resolve(repoRoot, 'product/runtime-shared/src/app-subs.ts'),
      resolve(repoRoot, 'product/runtime-client/src/app-sub-clients.ts'),
      resolve(
        repoRoot,
        'product/app-client/src/boot-browser-observability.ts'
      ),
      resolve(repoRoot, 'product/spaces-client/src/spaces-screen.tsx'),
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
