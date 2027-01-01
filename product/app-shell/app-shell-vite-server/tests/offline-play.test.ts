import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { removeTree } from '@platform/fs-server/remove-tree';
import { offlinePlay } from '@product/app-shell-vite-server/offline-play';
import { build } from 'vite';

test('a release with a hashed database worker saves only that copy for offline play', async () => {
  const root = mkdtempSync(join(tmpdir(), 'offline-play-'));
  const publicDir = join(root, 'public');
  const programs = join(publicDir, 'sql-workers', 'programs');
  mkdirSync(programs, { recursive: true });
  writeFileSync(join(programs, 'program-a123.js'), 'import "./chunk-b456.js"');
  writeFileSync(join(programs, 'chunk-b456.js'), 'export {}');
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
    expect(source).toContain('"/sql-workers/programs/program-a123.js"');
    expect(source).toContain('"/sql-workers/programs/chunk-b456.js"');
    expect(source).toContain('"/sql-workers/db-host-shared-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite3.wasm"');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

const FIRST_SCRIPT = '/assets/index-12345678.js';

function createWorkerHarness(
  mockFetch: (input: Request | string) => Promise<Response>,
  paths: string[] = [FIRST_SCRIPT]
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const stored = new Map<string, Response>();
  const batches: string[][] = [];
  const cacheHandle = {
    addAll: async (requests: Request[]) => {
      batches.push(requests.map((request) => new URL(request.url).pathname));
    },
    put: async (key: string, response: Response) => {
      stored.set(key, response);
    },
  };
  const sandbox = {
    self: {
      location: { origin: 'https://example.test' },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      },
      clients: { claim: async () => undefined },
      skipWaiting: async () => undefined,
    },
    caches: {
      open: async () => cacheHandle,
      keys: async () => [],
      delete: async () => true,
      match: async (path: string) => stored.get(path),
    },
    fetch: mockFetch,
    Request: class extends Request {
      constructor(input: string | URL | Request, init?: RequestInit) {
        super(
          typeof input === 'string'
            ? new URL(input, 'https://example.test')
            : input,
          init
        );
      }
    },
    Response,
    URL,
    release: {
      version: 'v1',
      entry: FIRST_SCRIPT,
      paths,
    },
    setTimeout: (fn: () => void) => fn(),
  };
  return { listeners, stored, sandbox, batches, cacheHandle };
}

test('offline installation bounds background work and continues past an unavailable sound', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const entry = '/assets/index-12345678.js';
  const styles = Array.from({ length: 12 }, (_, i) => `/assets/${i}.css`);
  const games = Array.from({ length: 24 }, (_, i) => `/assets/sound-${i}.mp3`);
  let active = 0;
  let peak = 0;
  const { listeners, stored, sandbox } = createWorkerHarness(async (input) => {
    if (input === '/') return new Response(entry);
    active++;
    peak = Math.max(active, peak);
    await Promise.resolve();
    active--;
    const path =
      input instanceof Request ? new URL(input.url).pathname : String(input);
    if (path === games[0]) throw new TypeError('unreachable');
    if (path.endsWith('.js')) return scriptResponse('game');
    if (path.endsWith('.css'))
      return new Response('game', { headers: { 'Content-Type': 'text/css' } });
    return new Response('game');
  });
  sandbox.release.paths.push(
    ...styles,
    ...games,
    '/assets/language-catalogue-ar-12345678.js',
    '/assets/language-catalogue-pl-12345678.js'
  );
  runInNewContext(source, sandbox);
  let installing: Promise<void> | undefined;
  listeners.get('install')?.({
    waitUntil: (work: Promise<void>) => {
      installing = work;
    },
  });
  await installing;
  expect(peak).toBeGreaterThan(0);
  expect(peak).toBeLessThanOrEqual(4);
  expect([...stored.keys()].sort()).toEqual(
    ['/', entry, ...styles, ...games.slice(1)].sort()
  );
});

test('a failed required file discards the incomplete release', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, stored, sandbox } = createWorkerHarness(async (input) => {
    if (input === '/') return new Response('/assets/index-12345678.js');
    const path =
      input instanceof Request ? new URL(input.url).pathname : String(input);
    if (path.endsWith('.css')) throw new TypeError('offline');
    return scriptResponse('game');
  });
  sandbox.release.paths.push('/1.css', '/2.css', '/3.css', '/4.css');
  let deleted = false;
  sandbox.caches.delete = async () => {
    deleted = true;
    stored.clear();
    return true;
  };
  runInNewContext(source, sandbox);
  const installing = Promise.withResolvers<void>();
  listeners.get('install')?.({ waitUntil: installing.resolve });
  await expect(installing.promise).rejects.toThrow('offline');
  expect(deleted).toBe(true);
  expect(stored.size).toBe(0);
});

function releasePage(entry: string): Response {
  return new Response(
    `<script type="importmap">{"imports":{}}</script><script type="module" src="${entry}"></script>`
  );
}

test('installation rejects a core module served as HTML instead of caching it', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, stored, sandbox } = createWorkerHarness(async (input) =>
    input === '/'
      ? releasePage(FIRST_SCRIPT)
      : new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
  );
  let deleted = false;
  sandbox.caches.delete = async () => {
    deleted = true;
    stored.clear();
    return true;
  };
  runInNewContext(worker, sandbox);
  const installing = Promise.withResolvers<void>();
  listeners.get('install')?.({ waitUntil: installing.resolve });
  await expect(installing.promise).rejects.toThrow(
    'Expected a JavaScript module'
  );
  expect(deleted).toBe(true);
  expect(stored.size).toBe(0);
});

test('a deferred module cut short after its headers is not cached', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const chunk = '/assets/board-aaaaaaaa.js';
  const { listeners, sandbox } = createWorkerHarness(
    async (input) => {
      if (input === '/') return releasePage(FIRST_SCRIPT);
      const path =
        input instanceof Request ? new URL(input.url).pathname : String(input);
      if (path === chunk)
        return scriptResponse(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError('Load failed'));
            },
          })
        );
      return scriptResponse('game');
    },
    [FIRST_SCRIPT, chunk]
  );
  runInNewContext(worker, sandbox);
  const installing = Promise.withResolvers<void>();
  listeners.get('install')?.({ waitUntil: installing.resolve });
  await expect(installing.promise).rejects.toThrow('Incomplete offline games');
});

test('offline worker retries transient 503 asset fetches and caches the recovered chunk', async () => {
  const workerSource = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  let fetchCalls = 0;
  const { listeners, stored, sandbox } = createWorkerHarness(async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return new Response('Asset temporarily unavailable', {
        status: 503,
        headers: { 'Retry-After': '0' },
      });
    }
    if (fetchCalls === 2) throw new TypeError('Load failed');
    return new Response('export const ok = true;', {
      status: 200,
      headers: { 'Content-Type': 'application/javascript' },
    });
  });
  runInNewContext(workerSource, sandbox);

  let responsePromise: Promise<Response> | undefined;
  const writes: Promise<void>[] = [];
  listeners.get('fetch')?.({
    request: new Request(
      'https://example.test/assets/retained-chunk-abcdef12.js'
    ),
    respondWith: (p: Promise<Response>) => {
      responsePromise = p;
    },
    waitUntil: (work: Promise<void>) => writes.push(work),
  });
  const response = await responsePromise;
  expect(response?.status).toBe(200);
  expect(await response?.text()).toBe('export const ok = true;');
  expect(fetchCalls).toBe(3);
  await Promise.all(writes);
  expect(stored.has('/assets/retained-chunk-abcdef12.js')).toBe(true);
});

function pageLoading(chunk: string): Response {
  const imports = { '/assets/board-steady12.js': chunk };
  return new Response(
    `<script type="importmap">${JSON.stringify({ imports })}</script><script type="module" src="${FIRST_SCRIPT}"></script>`
  );
}

async function savedPage(page: Response) {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, stored, sandbox } = createWorkerHarness(
    async (input) => (input === '/' ? page : scriptResponse('game')),
    [FIRST_SCRIPT, '/assets/board-aaaaaaaa.js']
  );
  runInNewContext(worker, sandbox);
  let saving: Promise<unknown> | undefined;
  listeners.get('install')?.({
    waitUntil: (work: Promise<unknown>) => {
      saving = work;
    },
  });
  await saving;
  return stored.get('/');
}

// regression: offline-copy-pairs-a-new-page-with-old-files
test('an update is saved only together with a page whose files all belong to it', async () => {
  expect(
    await savedPage(pageLoading('/assets/board-aaaaaaaa.js'))
  ).toBeInstanceOf(Response);
  await expect(
    savedPage(pageLoading('/assets/board-bbbbbbbb.js'))
  ).rejects.toThrow('Release changed during download');
});

test('a requested chunk reaches the page while its cache write is still pending', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, sandbox, cacheHandle } = createWorkerHarness(async () =>
    scriptResponse('game')
  );
  const writing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  cacheHandle.put = async () => {
    writing.resolve();
    await release.promise;
  };
  runInNewContext(source, sandbox);
  const writes: Promise<void>[] = [];
  let delivered = false;
  listeners.get('fetch')?.({
    request: new Request('https://example.test/assets/game.js'),
    respondWith: (work: Promise<Response>) => {
      void work.then(() => {
        delivered = true;
      });
    },
    waitUntil: (work: Promise<void>) => writes.push(work),
  });
  await writing.promise;
  await Promise.resolve();
  release.resolve();
  expect(delivered).toBe(true);
  expect(writes).toHaveLength(1);
  await Promise.all(writes);
});

test('a public page never falls back to the cached account application', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, sandbox } = createWorkerHarness(
    async () => new Response()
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

test('a missing game program rejects the release before the saved page is published', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, sandbox, stored } = createWorkerHarness(
    async (input) =>
      input === '/'
        ? new Response(FIRST_SCRIPT)
        : new Response(null, { status: 404 }),
    [FIRST_SCRIPT, '/assets/puzzles.js']
  );
  runInNewContext(worker, sandbox);
  const installing = Promise.withResolvers<void>();
  listeners.get('install')?.({ waitUntil: installing.resolve });
  await expect(installing.promise).rejects.toThrow();
  expect(stored.has('/')).toBe(false);
});

test.each([
  ['/', 'default', 'installed'],
  ['/more', 'default', 'installed'],
  ['/space/saved', 'default', 'installed'],
  ['/', 'reload', 'network'],
  ['/more', 'no-cache', 'network'],
  ['/unknown', 'default', 'network'],
] as const)(
  'online navigation to %s with %s uses %s',
  async (path, cache, expected) => {
    const worker = await Bun.file(
      join(import.meta.dir, '../src/offline-worker.js')
    ).text();
    const { listeners, sandbox, stored } = createWorkerHarness(
      async () => new Response('network')
    );
    stored.set('/', new Response('installed'));
    runInNewContext(worker, { ...sandbox, navigator: { onLine: true } });
    const response = Promise.withResolvers<Response>();
    listeners.get('fetch')?.({
      request: {
        method: 'GET',
        mode: 'navigate',
        destination: 'document',
        url: 'https://example.test' + path,
        cache,
      },
      respondWith: response.resolve,
    });
    expect(await (await response.promise).text()).toBe(expected);
  }
);

function scriptResponse(body: BodyInit) {
  return new Response(body, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
  });
}

test('a module download recovers from cached HTML and a connection lost after headers', async () => {
  const worker = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const path = '/assets/board-aaaaaaaa.js';
  const html = () =>
    new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
  const attempts: string[] = [];
  const { listeners, sandbox, stored } = createWorkerHarness(
    async (request) => {
      if (typeof request === 'string') throw new Error('Expected a request');
      attempts.push(request.cache);
      if (attempts.length === 1) return html();
      if (attempts.length === 2)
        return scriptResponse(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError('Load failed'));
            },
          })
        );
      return scriptResponse('export default 1');
    }
  );
  stored.set(path, html());
  runInNewContext(worker, sandbox);
  const response = Promise.withResolvers<Response>();
  const writes: Promise<void>[] = [];
  listeners.get('fetch')?.({
    request: new Request('https://example.test' + path),
    respondWith: response.resolve,
    waitUntil: (work: Promise<void>) => writes.push(work),
  });
  expect(await (await response.promise).text()).toBe('export default 1');
  await Promise.all(writes);
  expect(attempts).toEqual(['default', 'reload', 'reload']);
  expect(await stored.get(path)?.text()).toBe('export default 1');
});
