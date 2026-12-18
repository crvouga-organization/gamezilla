// @io-wall-ok network filesystem process environment
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createNodeFsObjectStore } from '@pkgs/object-store-node-fs-server-ts/impl-node-fs';
import { wallNodeFs } from '@pkgs/object-store-node-fs-server-ts/wall-node-fs';
import { build } from 'vite';
import { bootLocalhostStack } from './boot-stack';
import {
  DOCUMENT_CACHE_CONTROL,
  HASHED_ASSET_CACHE_CONTROL,
  SQLITE_WEB_COEP,
  SQLITE_WEB_COOP,
} from './dist-headers';
import { prepareReleasePublic, releaseArtifacts } from './release-artifacts';
import { parseStackOptions } from './stack-options';

const PACKAGE_DIR = join(import.meta.dir, '..');
const REPO_ROOT = join(PACKAGE_DIR, '../..');
const artifacts = releaseArtifacts(PACKAGE_DIR, null);
const options = parseStackOptions(['--synthetic-population-workers=0']);

async function buildRelease(apiOrigin: string): Promise<void> {
  prepareReleasePublic(PACKAGE_DIR, artifacts);
  process.env['PRODUCT_PUBLIC_DIR'] = artifacts.publicDir;
  process.env['VITE_API_URL'] = apiOrigin;
  process.env['VITE_TEST_HOOKS'] = '0';
  process.env['VITE_COMMIT_HASH'] = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: REPO_ROOT,
  })
    .toString()
    .trim();
  process.env['VITE_COMMIT_DATE'] = execFileSync(
    'git',
    ['log', '-1', '--format=%cI', 'HEAD'],
    { cwd: REPO_ROOT }
  )
    .toString()
    .trim();
  await build({
    configFile: join(PACKAGE_DIR, 'vite.config.mts'),
    mode: 'production',
    cacheDir: artifacts.viteCacheDir,
    build: { outDir: artifacts.distDir, emptyOutDir: true, minify: false },
  });
}

function serveRelease(origin: string): ReturnType<typeof Bun.serve> {
  const store = createNodeFsObjectStore({
    rootDir: artifacts.distDir,
    fs: wallNodeFs(),
    layout: 'tree',
  });
  return Bun.serve({
    hostname: '127.0.0.1',
    port: Number(new URL(origin).port),
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
      if (path.split('/').includes('..'))
        return new Response(null, { status: 400 });
      const file =
        (await store.get(path || 'index.html')) ??
        (request.headers.get('accept')?.includes('text/html')
          ? await store.get('index.html')
          : null);
      if (file === null) return new Response(null, { status: 404 });
      return new Response(file.body, {
        headers: {
          'Content-Type': path.endsWith('.wasm')
            ? 'application/wasm'
            : file.contentType,
          'Cross-Origin-Opener-Policy': SQLITE_WEB_COOP,
          'Cross-Origin-Embedder-Policy': SQLITE_WEB_COEP,
          ...(file.contentType.startsWith('text/html')
            ? { 'Cache-Control': DOCUMENT_CACHE_CONTROL }
            : path.startsWith('assets/')
              ? { 'Cache-Control': HASHED_ASSET_CACHE_CONTROL }
              : {}),
        },
      });
    },
  });
}

function scenarioCount(spec: string): number {
  return (readFileSync(spec, 'utf8').match(/^\s*Scenario/gm) ?? []).length;
}


const stack = await bootLocalhostStack(options, true, 'isolated');
await buildRelease(stack.manifest.apiOrigin);
serveRelease(stack.manifest.webOrigin);
console.log('READY', stack.manifest.webOrigin, stack.manifest.observabilityTraceDir);
