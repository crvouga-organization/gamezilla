import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import {
  RELEASE_STORE_ATTEMPTS,
  retainReleaseAssets,
} from '../scripts/retain-release-assets';
import { serveAsset } from '../src/asset-fallback';
import { retainedAssetStore } from '../src/retained-asset-store';
import { serveRetainedAsset } from '../src/retained-assets';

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
  fetch: () => Promise.resolve(new Response(null, { status: 404 })),
};

// regression: deployed-game-assets-disappear
test('an open tab can load its original board and styles after two newer releases', async () => {
  const store = new ObjectStoreImplInMemory();
  const original = {
    'board-old12345.js': 'export const board = "original board ♞";',
    'board-old12345.css': '.board { color: blue; }',
    'pieces-old12345.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  };
  await retainReleaseAssets(await release(original), store);
  await retainReleaseAssets(
    await release({ 'board-new12345.js': 'new board' }),
    store
  );
  await retainReleaseAssets(
    await release({ 'board-last1234.js': 'latest board' }),
    store
  );
  for (const [name, content] of Object.entries(original)) {
    const response = await serveAsset(
      oldTabRequest(`/assets/${name}`),
      missingBinding,
      (request) => serveRetainedAsset(request, store)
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

test('current assets bypass the archive, even when storage is unavailable', async () => {
  const current = new Response('current board');
  const response = await serveAsset(
    oldTabRequest('/assets/board-12345678.js'),
    { fetch: () => Promise.resolve(current) },
    () => Promise.reject(new Error('Storage unavailable'))
  );
  expect(response).toBe(current);
});

test('HEAD returns the archived metadata without a body', async () => {
  const store = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.css': '.board {}' }),
    store
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.css', 'HEAD'),
    store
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
    (request) => serveRetainedAsset(request, store)
  );
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-store');
});

test('an archive outage is retryable and never cached as a missing file', async () => {
  const response = await serveAsset(
    oldTabRequest('/assets/board-12345678.js'),
    missingBinding,
    () => Promise.reject(new Error('Storage unavailable'))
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
    const response = await serveRetainedAsset(oldTabRequest(path), {
      get: () => Promise.reject(new Error('Must not access private objects')),
    });
    expect(response).toBeNull();
  }
  expect(
    await serveRetainedAsset(
      oldTabRequest('/assets/board-12345678.js', 'POST'),
      {
        get: () => Promise.reject(new Error('Must not read on POST')),
      }
    )
  ).toBeNull();
});

test('publishing an existing hash does not overwrite its original bytes', async () => {
  const store = new ObjectStoreImplInMemory();
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'original' }),
    store
  );
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'unexpected replacement' }),
    store
  );
  const response = await serveRetainedAsset(
    oldTabRequest('/assets/board-12345678.js'),
    store
  );
  expect(await response?.text()).toBe('original');
});

test('a release fails if any asset cannot be archived', async () => {
  const directory = await release({ 'board-12345678.js': 'board' });
  await expect(
    retainReleaseAssets(directory, {
      head: () => Promise.resolve(false),
      put: () => Promise.reject(new Error('Upload failed')),
    })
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
      fetch(_input, init) {
        return new Promise((resolve) => {
          const method = String(init?.method);
          const failedBefore = requests.includes(method);
          requests.push(method);
          if (!failedBefore) {
            resolve(new Response(null, { status: 500 }));
            return;
          }
          resolve(
            new Response(null, { status: method === 'HEAD' ? 404 : 200 })
          );
        });
      },
    },
    RELEASE_STORE_ATTEMPTS
  );
  if (store === null) throw new Error('Expected a release asset store');
  await retainReleaseAssets(
    await release({ 'board-12345678.js': 'board' }),
    store
  );
  expect(requests).toEqual(['HEAD', 'HEAD', 'PUT', 'PUT']);
});

test('unversioned files cannot enter the immutable archive', async () => {
  const directory = await release({ 'board.js': 'board' });
  await expect(
    retainReleaseAssets(directory, new ObjectStoreImplInMemory())
  ).rejects.toThrow('not a versioned file');
});

test('a slow archive lookup does not block the next available upload slot', async () => {
  const files = Array.from(
    { length: 65 },
    (_, i) => ['board-' + String(i) + '-12345678.js', 'board'] as const
  );
  const directory = await release(Object.fromEntries(files));
  const first = Promise.withResolvers<undefined>();
  const seen = new Set<string>();
  let active = 0;
  let peak = 0;
  await retainReleaseAssets(directory, {
    head: async (key) => {
      active++;
      peak = Math.max(peak, active);
      seen.add(key);
      if (seen.size === 1) await first.promise;
      else await Promise.resolve();
      if (seen.size === files.length) first.resolve(undefined);
      active--;
      return true;
    },
    put: () => Promise.reject(new Error('A retained asset was overwritten')),
  });
  expect(peak).toBe(32);
  expect(seen.size).toBe(files.length);
});
