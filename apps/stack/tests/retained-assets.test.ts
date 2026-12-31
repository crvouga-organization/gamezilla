import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import {
  RELEASE_STORE_ATTEMPTS,
  retainReleaseAssets,
} from '../scripts/retain-release-assets';
import { serveAsset } from '../src/asset-fallback';
import { retainedAssetStore } from '../src/retained-asset-store';
import {
  archiveKey,
  type RetainedAssetCache,
  retainedLookupUrl,
  serveRetainedAsset,
} from '../src/retained-assets';

const NOW = Date.UTC(2026, 11, 21);
const DAY_MS = 86_400_000;
const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0))
    removeTree(directory, { whenLocked: 'leave' });
});

async function release(
  files: Readonly<Record<string, string>>
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'retained-assets-'));
  scratch.push(directory);
  await mkdir(join(directory, 'assets'));
  for (const [name, content] of Object.entries(files))
    await writeFile(join(directory, 'assets', name), content);
  await writeFile(join(directory, 'index.html'), '<!doctype html>');
  return directory;
}

function oldTabRequest(path: string, method = 'GET'): Request {
  return new Request(`https://app.example.test${path}`, { method });
}

const missingBinding = {
  fetch: async () => new Response(null, { status: 404 }),
};

// regression: deployed-game-assets-disappear
test('an open tab can load its original board and styles after two newer releases', async () => {
  const store = new ObjectStoreImplInMemory();
  const original = {
    'board-old12345.js': 'export const board = "original board ♞";',
    'board-old12345.css': '.board { color: blue; }',
    'pieces-old12345.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  };
  await retainReleaseAssets(await release(original), store, NOW);
  await retainReleaseAssets(
    await release({ 'board-new12345.js': 'new board' }),
    store,
    NOW
  );
  await retainReleaseAssets(
    await release({ 'board-last1234.js': 'latest board' }),
    store,
    NOW
  );
  for (const [name, content] of Object.entries(original)) {
    const response = await serveAsset(
      oldTabRequest(`/assets/${name}`),
      missingBinding,
      (request) => serveRetainedAsset(request, store, NOW)
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(content);
    expect(response.headers.get('content-length')).toBe(
      String(new TextEncoder().encode(content).length)
    );
    expect(response.headers.get('cache-control')).toContain('immutable');
    expect(response.headers.get('content-type')).not.toContain('text/html');
    expect(response.headers.get('cross-origin-embedder-policy')).toBe(
      'require-corp'
    );
  }
  expect(await store.head('index.html')).toBe(false);
});

test('an old tab finds its files two weeks after the release that dropped them, in any epoch', async () => {
  for (let day = 0; day < 7; day++) {
    const releasedAt = NOW + day * DAY_MS;
    const store = new ObjectStoreImplInMemory();
    await retainReleaseAssets(
      await release({ 'board-12345678.js': 'old board' }),
      store,
      releasedAt
    );
    const response = await serveRetainedAsset(
      oldTabRequest('/assets/board-12345678.js'),
      store,
      releasedAt + 14 * DAY_MS
    );
    expect(await response?.text()).toBe('old board');
  }
});

test('a file still in use is archived again before its first copy expires', async () => {
  const store = new ObjectStoreImplInMemory();
  const directory = await release({ 'board-12345678.js': 'board' });
  await retainReleaseAssets(directory, store, NOW);
  await retainReleaseAssets(directory, store, NOW);
  expect(await store.listKeys()).toHaveLength(1);
  await retainReleaseAssets(directory, store, NOW + 7 * DAY_MS);
  await store.delete(archiveKey('board-12345678.js', NOW));
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.js'),
    store,
    NOW + 21 * DAY_MS
  );
  expect(await response?.text()).toBe('board');
});

test('files archived before epochs existed are still served', async () => {
  const store = new ObjectStoreImplInMemory();
  await store.put(
    'board-12345678.js',
    new TextEncoder().encode('legacy board'),
    'text/javascript'
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.js'),
    store,
    NOW
  );
  expect(await response?.text()).toBe('legacy board');
});

test('current assets bypass the archive, even when storage is unavailable', async () => {
  const current = new Response('current board');
  const response = await serveAsset(
    oldTabRequest('/assets/board-12345678.js'),
    { fetch: async () => current },
    async () => {
      throw new Error('Storage unavailable');
    }
  );
  expect(response).toBe(current);
});

test('HEAD returns the archived metadata without a body', async () => {
  const store = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.css': '.board {}' }),
    store,
    NOW
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.css', 'HEAD'),
    store,
    NOW
  );
  expect(response?.status).toBe(200);
  expect(response?.headers.get('content-type')).toContain('text/css');
  expect(response?.headers.get('content-length')).toBe('9');
  expect(await response?.text()).toBe('');
});

test('an unknown version remains an uncacheable 404', async () => {
  const store = new ObjectStoreImplInMemory();
  const response = await serveAsset(
    oldTabRequest('/assets/missing-12345678.js'),
    missingBinding,
    (request) => serveRetainedAsset(request, store, NOW)
  );
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-store');
});

test('an archive outage is retryable and never cached as a missing file', async () => {
  const response = await serveAsset(
    oldTabRequest('/assets/board-12345678.js'),
    missingBinding,
    async () => {
      throw new Error('Storage unavailable');
    }
  );
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('retry-after')).toBe('5');
});

test('only versioned public asset paths can read the archive', async () => {
  const paths = [
    '/index.html',
    '/assets/board.js',
    '/assets/../private-12345678.json',
    '/assets/%2e%2e%2fprivate-12345678.json',
    '/assets/folder/board-12345678.js',
    '/assets/board..-12345678.js',
  ];
  for (const path of paths) {
    const response = await serveRetainedAsset(
      oldTabRequest(path),
      {
        get: async () => {
          throw new Error('Must not access private objects');
        },
      },
      NOW
    );
    expect(response).toBeNull();
  }
  expect(
    await serveRetainedAsset(
      oldTabRequest('/assets/board-12345678.js', 'POST'),
      {
        get: async () => {
          throw new Error('Must not read on POST');
        },
      },
      NOW
    )
  ).toBeNull();
});

test('publishing an existing hash does not overwrite its original bytes', async () => {
  const store = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'original' }),
    store,
    NOW
  );
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'unexpected replacement' }),
    store,
    NOW
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.js'),
    store,
    NOW
  );
  expect(await response?.text()).toBe('original');
});

test('a release fails if any asset cannot be archived', async () => {
  const directory = await release({ 'board-12345678.js': 'board' });
  await expect(
    retainReleaseAssets(
      directory,
      {
        head: async () => false,
        put: async () => {
          throw new Error('Upload failed');
        },
      },
      NOW
    )
  ).rejects.toThrow('Upload failed');
});

// regression: release-fails-on-one-storage-500
test('a release survives a storage server error that clears on retry', async () => {
  const requests: string[] = [];
  const store = await retainedAssetStore(
    {
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_BUCKET: 'releases',
      S3_ENDPOINT: 'https://s3.test',
      S3_REGION: 'auto',
    },
    {
      async fetch(_input, init) {
        const method = String(init?.method);
        const failedBefore = requests.includes(method);
        requests.push(method);
        if (!failedBefore) return new Response(null, { status: 500 });
        return new Response(null, { status: method === 'HEAD' ? 404 : 200 });
      },
    },
    RELEASE_STORE_ATTEMPTS
  );
  if (store === null) throw new Error('Expected a release asset store');
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'board' }),
    store,
    NOW
  );
  expect(requests).toEqual(['HEAD', 'HEAD', 'PUT', 'PUT']);
});

test.each(['board.js', 'board-12345678.map'])(
  '%s cannot enter the public immutable archive',
  async (name) => {
    const directory = await release({ [name]: 'board' });
    await expect(
      retainReleaseAssets(directory, new ObjectStoreImplInMemory(), NOW)
    ).rejects.toThrow('not a versioned file');
  }
);

test('a slow archive lookup does not block the next available upload slot', async () => {
  const files = Array.from({ length: 65 }, (_, i) => [
    'board-' + String(i) + '-12345678.js',
    'board',
  ]);
  const directory = await release(Object.fromEntries(files));
  const first = Promise.withResolvers<void>();
  const seen = new Set<string>();
  let active = 0;
  let peak = 0;
  await retainReleaseAssets(
    directory,
    {
      head: async (key) => {
        active++;
        peak = Math.max(peak, active);
        seen.add(key);
        if (seen.size === 1) await first.promise;
        else await Promise.resolve();
        if (seen.size === files.length) first.resolve();
        active--;
        return true;
      },
      put: async () => {
        throw new Error('A retained asset was overwritten');
      },
    },
    NOW
  );
  expect(peak).toBe(32);
  expect(seen.size).toBe(files.length);
});

function edgeCacheForTest(): {
  readonly cache: RetainedAssetCache;
  readonly settled: () => Promise<void>;
  readonly keys: () => readonly string[];
} {
  const entries = new Map<string, Response>();
  const pending: Promise<void>[] = [];
  return {
    cache: {
      edge: {
        match: async (url) => entries.get(url)?.clone(),
        put: async (url, response) => {
          const body = await response.arrayBuffer();
          entries.set(url, new Response(body, { headers: response.headers }));
        },
      },
      defer: (task) => {
        pending.push(task);
      },
    },
    settled: async () => {
      await Promise.all(pending.splice(0));
    },
    keys: () => [...entries.keys()],
  };
}

function countingStore(inner: Pick<ObjectStore, 'get'>): {
  readonly store: Pick<ObjectStore, 'get'>;
  readonly reads: () => number;
} {
  let reads = 0;
  return {
    store: {
      get: async (key) => {
        reads++;
        return inner.get(key);
      },
    },
    reads: () => reads,
  };
}

test('a repeated lookup of a missing version reads storage only once per edge', async () => {
  const edge = edgeCacheForTest();
  const counted = countingStore(new ObjectStoreImplInMemory());
  const lookup = () =>
    serveAsset(
      oldTabRequest('/assets/missing-12345678.js'),
      missingBinding,
      (request) => serveRetainedAsset(request, counted.store, NOW, edge.cache)
    );
  const first = await lookup();
  await edge.settled();
  const readsAfterFirst = counted.reads();
  const second = await lookup();
  expect(first.status).toBe(404);
  expect(second.status).toBe(404);
  expect(second.headers.get('cache-control')).toBe('no-store');
  expect(readsAfterFirst).toBe(5);
  expect(counted.reads()).toBe(readsAfterFirst);
});

test('a repeated lookup of an archived file is answered from the edge with the same bytes', async () => {
  const edge = edgeCacheForTest();
  const inner = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'board' }),
    inner,
    NOW
  );
  const counted = countingStore(inner);
  const lookup = (method = 'GET') =>
    serveRetainedAsset(
      oldTabRequest('/assets/board-12345678.js', method),
      counted.store,
      NOW + 14 * DAY_MS,
      edge.cache
    );
  expect(await (await lookup())?.text()).toBe('board');
  await edge.settled();
  const readsAfterFirst = counted.reads();
  const again = await lookup();
  expect(await again?.text()).toBe('board');
  expect(again?.headers.get('cache-control')).toContain('immutable');
  const head = await lookup('HEAD');
  expect(head?.status).toBe(200);
  expect(head?.headers.get('content-length')).toBe('5');
  expect(await head?.text()).toBe('');
  expect(counted.reads()).toBe(readsAfterFirst);
});

test('edge lookups never share a key with the public asset path', async () => {
  const edge = edgeCacheForTest();
  await serveRetainedAsset(
    oldTabRequest('/assets/missing-12345678.js'),
    new ObjectStoreImplInMemory(),
    NOW,
    edge.cache
  );
  await edge.settled();
  const request = oldTabRequest('/assets/missing-12345678.js');
  expect(edge.keys()).toEqual([
    retainedLookupUrl(request, 'missing-12345678.js'),
  ]);
  expect(edge.keys()).not.toContain(request.url);
});

test('a failed edge write never fails the asset response', async () => {
  const inner = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'board' }),
    inner,
    NOW
  );
  const pending: Promise<void>[] = [];
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.js'),
    inner,
    NOW,
    {
      edge: {
        match: async () => undefined,
        put: async () => {
          throw new Error('edge cache unavailable');
        },
      },
      defer: (task) => {
        pending.push(task);
      },
    }
  );
  expect(await response?.text()).toBe('board');
  await Promise.all(pending);
});

test('an old tab recovers after late archival across promotion, rollback and redeployment', async () => {
  const edge = edgeCacheForTest();
  const store = new ObjectStoreImplInMemory();
  const names = ['board-old12345.js', 'board-new12345.js'];
  const load = (name: string, live: string, time: number) =>
    serveAsset(
      oldTabRequest('/assets/' + name),
      {
        fetch: async () =>
          name === live
            ? new Response(live)
            : new Response(null, { status: 404 }),
      },
      (request) => serveRetainedAsset(request, store, time, edge.cache)
    );
  expect(
    (await load('board-old12345.js', 'board-new12345.js', NOW)).status
  ).toBe(404);
  await edge.settled();
  for (const name of names)
    await retainReleaseAssets(await release({ [name]: name }), store, NOW);
  for (const live of [...names, ...names]) {
    for (const name of names)
      expect(await (await load(name, live, NOW + 5000)).text()).toBe(name);
    await edge.settled();
  }
});

test('the supported copy survives expiry of every rolling archive and later publications', async () => {
  const rolling = new ObjectStoreImplInMemory();
  const supported = new ObjectStoreImplInMemory();
  const name = 'board-12345678.js';
  await retainReleaseAssets(
    await release({ [name]: 'old' }),
    rolling,
    NOW,
    supported
  );
  await rolling.deleteMany(await rolling.listKeys());
  const later = NOW + 90 * DAY_MS;
  await retainReleaseAssets(
    await release({ [name]: 'collision' }),
    rolling,
    later,
    supported
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/' + name),
    { get: (key) => rolling.get(key), supported },
    later
  );
  expect(await response?.text()).toBe('old');
});
