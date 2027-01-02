import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createWorkerHarness } from './offline-worker-harness';

function createReleaseCaches(entries: Record<string, Record<string, string>>) {
  const saved = new Map(
    Object.entries(entries).map(([name, files]) => [
      name,
      new Map(Object.entries(files)),
    ])
  );
  const find = (name: string, path: string) => {
    const text = saved.get(name)?.get(path);
    return text === undefined
      ? undefined
      : new Response(text, { headers: { 'Content-Type': 'text/javascript' } });
  };
  return {
    saved,
    caches: {
      keys: async () => [...saved.keys()],
      delete: async (name: string) => saved.delete(name),
      match: async (path: string, { cacheName }: { cacheName: string }) =>
        find(cacheName, path),
      open: async (name: string) => {
        const files = saved.get(name) ?? new Map<string, string>();
        saved.set(name, files);
        return {
          match: async (path: string) => find(name, path),
          put: async (path: string, response: Response) => {
            files.set(path, await response.text());
          },
        };
      },
    },
  };
}

async function runningWorker(options: {
  readonly caches: object;
  readonly waiting?: { state: string; postMessage: (said: string) => void };
  readonly held?: readonly string[];
}) {
  const source = await Bun.file(
    join(import.meta.dir, '../src/offline-worker.js')
  ).text();
  const { listeners, sandbox } = createWorkerHarness(async () => {
    throw new TypeError('unreachable');
  });
  const self = Object.assign(sandbox.self, {
    registration: { waiting: options.waiting ?? null },
    navigator: {
      locks: {
        query: async () => ({
          held: (options.held ?? []).map((name) => ({ name })),
        }),
      },
    },
  });
  sandbox.release.paths.push('/sql-workers/sqlite-worker.js');
  runInNewContext(source, { ...sandbox, self, caches: options.caches });
  const answer = async (type: string, event: object) => {
    let result: Promise<unknown> = Promise.resolve();
    const settle = (promise: Promise<unknown>) => {
      result = promise;
    };
    listeners.get(type)?.({
      ...event,
      waitUntil: settle,
      respondWith: settle,
    });
    return await result;
  };
  const open = async (path: string, destination = '') => {
    const request = {
      method: 'GET',
      url: `https://example.test${path}`,
      mode: destination === '' ? 'cors' : 'navigate',
      destination,
      cache: 'default',
    };
    const response = await answer('fetch', { request });
    return response instanceof Response ? response : undefined;
  };
  return { answer, open };
}

test('a page still open on the release before keeps its files, offline too', async () => {
  const { caches, saved } = createReleaseCaches({
    'offline-running': { '/running': 'offline-play-v0' },
    'offline-play-older': {},
    'offline-play-v0': { '/assets/old-12345678.js': 'old' },
    'offline-play-v1': { '/': 'page' },
  });
  const worker = await runningWorker({ caches });
  await worker.answer('activate', {});
  expect([...saved.keys()]).toEqual([
    'offline-running',
    'offline-play-v0',
    'offline-play-v1',
  ]);
  const old = await worker.open('/assets/old-12345678.js');
  expect(await old?.text()).toBe('old');
});

test('opening the app starts a downloaded release at once, and never while someone plays', async () => {
  const { caches } = createReleaseCaches({
    'offline-running': {
      '/running': 'offline-play-v1',
      '/waiting': 'offline-play-v2',
    },
    'offline-play-v1': { '/': 'now', '/sql-workers/sqlite-worker.js': 'now' },
    'offline-play-v2': {
      '/': 'next',
      '/assets/next-12345678.js': 'next',
      '/sql-workers/sqlite-worker.js': 'next',
    },
  });
  const said: string[] = [];
  const waiting = {
    state: 'installed',
    postMessage: (word: string) => void said.push(word),
  };
  const read = async (worker: Awaited<ReturnType<typeof runningWorker>>) => [
    await (await worker.open('/', 'document'))?.text(),
    await (await worker.open('/sql-workers/sqlite-worker.js'))?.text(),
  ];
  const playing = await runningWorker({
    caches,
    waiting,
    held: ['live-update-playing:one'],
  });
  expect(await read(playing)).toEqual(['now', 'now']);
  expect(said).toEqual([]);

  const quiet = await runningWorker({ caches, waiting, held: ['other'] });
  expect(await read(quiet)).toEqual(['next', 'next']);
  expect(said).toEqual(['apply-game-update']);
  const part = await quiet.open('/assets/next-12345678.js');
  expect(await part?.text()).toBe('next');

  const none = await runningWorker({ caches });
  expect(await read(none)).toEqual(['now', 'now']);
});
