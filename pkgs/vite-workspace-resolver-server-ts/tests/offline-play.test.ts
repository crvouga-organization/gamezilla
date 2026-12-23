import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { offlinePlay } from '@pkgs/vite-workspace-resolver-server-ts/offline-play';
import { build } from 'vite';

test('a release with a hashed database worker saves only that copy for offline play', async () => {
  const root = mkdtempSync(join(tmpdir(), 'offline-play-'));
  const publicDir = join(root, 'public');
  mkdirSync(join(publicDir, 'sql-workers'), { recursive: true });
  for (const name of [
    'db-host-shared-worker.js',
    'sql-host.html',
    'sql-host.js',
    'sqlite-worker.js',
    'sqlite3.wasm',
  ])
    writeFileSync(join(publicDir, 'sql-workers', name), name);
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><script type="module" src="./entry.js"></script>'
  );
  writeFileSync(join(root, 'entry.js'), 'globalThis.opened = true;\n');
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      publicDir: false,
      plugins: [
        {
          name: 'hashed-worker',
          generateBundle() {
            for (const fileName of [
              'assets/sqlite-worker-0123456789abcdef.js',
              'assets/sqlite3-0123456789abcdef.wasm',
            ])
              this.emitFile({ type: 'asset', fileName, source: fileName });
          },
        },
        offlinePlay(publicDir),
      ],
    });
    const source = await Bun.file(join(root, 'dist/offline-play.js')).text();

    expect(source).toContain('"/assets/sqlite-worker-0123456789abcdef.js"');
    expect(source).toContain('"/assets/sqlite3-0123456789abcdef.wasm"');
    expect(source).toContain('"/sql-workers/db-host-shared-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite3.wasm"');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

function createWorkerHarness(mockFetch: () => Promise<Response>) {
  const listeners = new Map<string, (event: unknown) => void>();
  const stored = new Map<string, Response>();
  const cacheHandle = {
    addAll: () => Promise.resolve(undefined),
    put: (key: string, response: Response) =>
      new Promise<void>((resolve) => {
        stored.set(key, response);

        resolve();
      }),
  };
  const sandbox = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      },
      clients: { claim: () => Promise.resolve(undefined) },
      skipWaiting: () => Promise.resolve(undefined),
    },
    caches: {
      open: () => Promise.resolve(cacheHandle),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(true),
      match: (path: string) => Promise.resolve(stored.get(path)),
    },
    fetch: mockFetch,
    Request,
    Response,
    URL,
    release: {
      version: 'v1',
      entry: '/assets/index-12345678.js',
      paths: ['/assets/index-12345678.js'],
    },
    setTimeout: (fn: () => void) => fn(),
  };
  return { listeners, stored, sandbox };
}

test('offline worker retries transient 503 asset fetches and caches the recovered chunk', async () => {
  const workerSource = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  let fetchCalls = 0;
  const { listeners, stored, sandbox } = createWorkerHarness(
    () =>
      new Promise((resolve) => {
        fetchCalls += 1;
        if (fetchCalls === 1) {
          resolve(
            new Response('Asset temporarily unavailable', {
              status: 503,
              headers: { 'Retry-After': '0' },
            })
          );
          return;
        }
        if (fetchCalls === 2) throw new TypeError('Load failed');
        resolve(
          new Response('export const ok = true;', {
            status: 200,
            headers: { 'Content-Type': 'application/javascript' },
          })
        );
      })
  );
  runInNewContext(workerSource, sandbox);

  let responsePromise: Promise<Response> | undefined;
  listeners.get('fetch')?.({
    request: new Request(
      'https://example.test/assets/retained-chunk-abcdef12.js'
    ),
    respondWith: (p: Promise<Response>) => {
      responsePromise = p;
    },
  });
  const response = await responsePromise;
  expect(response?.status).toBe(200);
  expect(await response?.text()).toBe('export const ok = true;');
  expect(fetchCalls).toBe(3);
  expect(stored.has('/assets/retained-chunk-abcdef12.js')).toBe(true);
});

test('a public page never falls back to the cached account application', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, sandbox } = createWorkerHarness(
    () =>
      new Promise((resolve) => {
        resolve(new Response());
      })
  );
  runInNewContext(worker, sandbox);
  const intercepted: string[] = [];
  for (const path of [
    '/privacy?from=campaign',
    '/terms',
    '/delete-account',
    '/profile',
  ]) {
    listeners.get('fetch')?.({
      request: {
        method: 'GET',
        mode: 'navigate',
        destination: 'document',
        url: 'https://example.test' + path,
      },
      respondWith: () => intercepted.push(path),
    });
  }
  expect(intercepted).toEqual(['/profile']);
});
