// @io-wall-ok environment filesystem
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  brandHtmlPlugin,
  renderBrandHtml,
} from '@libs/product-brand-shared-ts/brand-html';
import {
  CLIENT_BOOT_ENTRIES,
  CLIENT_OPENING_GROUPS,
  CLIENT_STAGES,
  DEFERRED_SCREEN_ENTRIES,
} from '@libs/runtime-client-ts/game-chunks';
import { getConfig } from '@lingui/conf';
import { feedbackDevPlugin } from '@pkgs/feedback-server-ts/vite';
import {
  hashedSqliteWorker,
  sqliteWebAssets,
} from '@pkgs/sql-client-sqlite-web-server-ts/sqlite-web-assets';
import {
  DEFAULT_WORKSPACE_SCOPES,
  workspaceExportsResolver,
} from '@pkgs/vite-exports-server-ts/workspace';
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
import { build, defineConfig, type Plugin, type PluginOption } from 'vite';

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
  '/a11y-shared-ts/src/accessible-name.ts',
  '/a11y-shared-ts/src/roles.ts',
  '/object-store-opfs-shared-ts/src/impl-cache-api.ts',
  '/object-store-root-shared-ts/src/impl-in-memory.ts',
  '/ui-root-client-ts/src/icons.ts',
];

function publicDocumentsDev(): Plugin {
  return {
    name: 'public-documents-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split('?')[0];
        if (!path || !/^\/(play|privacy|terms|delete-account)$/.test(path))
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

async function standaloneBoard(entry: string): Promise<string> {
  const result = await build({
    configFile: false,
    plugins: [solid()],
    publicDir: false,
    logLevel: 'error',
    build: {
      target: 'es2022',
      write: false,
      lib: { entry, name: 'LocalChess', formats: ['iife'] },
      minify: true,
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  if (!output || !('output' in output) || output.output.length !== 1)
    throw new Error('Local chess must build as one independent script');
  const script = output.output[0];
  if (
    !script ||
    script.type !== 'chunk' ||
    script.imports.length ||
    script.dynamicImports.length
  )
    throw new Error('Local chess must not import the account application');
  return script.code;
}

function localChess(): Plugin {
  const dir = resolve(repoRoot, 'pkgs/chess-board-root-client-ts');
  const entry = resolve(dir, 'src/local-chess.ts');
  const html = renderBrandHtml(
    readFileSync(resolve(dir, 'src/local-chess.html'), 'utf8')
  );
  const license = readFileSync(
    resolve(dir, 'node_modules/chess.js/LICENSE'),
    'utf8'
  );
  return {
    name: 'local-chess',
    async buildStart() {
      if (this.meta.watchMode) return;
      const source = await standaloneBoard(entry);
      this.emitFile({ type: 'asset', source, fileName: 'local-chess.js' });
      this.emitFile({
        type: 'asset',
        fileName: 'local-chess.html',
        source: html,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'chess-license.txt',
        source: license,
      });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0];
        if (path === '/local-chess.js') request.url = '/@fs/' + entry;
        if (path !== '/local-chess' && path !== '/chess-license.txt')
          return next();
        response.setHeader(
          'Content-Type',
          path === '/local-chess'
            ? 'text/html; charset=utf-8'
            : 'text/plain; charset=utf-8'
        );
        response.end(path === '/local-chess' ? html : license);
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
    localChess(),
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
    linguiMacro({ descriptorFields: 'all', linguiConfig }),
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
  },
}));
