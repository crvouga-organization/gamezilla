import { afterAll, describe, expect, test } from 'bun:test';
import { runObjectStoreContractTests } from '@pkgs/object-store-root-shared-ts/object-store-contract';
import { normalizeObjectStoreRootPrefix } from '@pkgs/object-store-root-shared-ts/prefixes';
import { createS3ObjectStore } from '@pkgs/object-store-s3-server-ts/impl-s3';
import {
  S3_ACCESS_KEY_ID,
  S3_BUCKET,
  S3_REGION,
  S3_SECRET_ACCESS_KEY,
  startS3Server,
} from '@pkgs/s3-server-ts/s3-server';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';

const SECOND_BUCKET = 'preview-uploads';
const handle = await startS3Server({ buckets: [S3_BUCKET, SECOND_BUCKET] });
const s3Config = {
  endpoint: handle.endpoint,
  accessKeyId: S3_ACCESS_KEY_ID,
  secretAccessKey: S3_SECRET_ACCESS_KEY,
  bucket: S3_BUCKET,
  region: S3_REGION,
};

describe('ObjectStore S3-compatible (contract)', () => {
  const adapters = createHarnessAdapters({ seed: 1 });
  const createStore = () =>
    createS3ObjectStore({
      ...s3Config,
      rootPrefix: normalizeObjectStoreRootPrefix(
        `dst-contract/${adapters.createId()}/`
      ),
      http: { fetch: (input, init) => globalThis.fetch(input, init) },
    });

  runObjectStoreContractTests(createStore);
  test('keeping and deleting the same picture name in two environments keeps their contents separate', async () => {
    const store = (bucket: string) =>
      createS3ObjectStore({
        ...s3Config,
        bucket,
        rootPrefix: 'uploads/',
        http: { fetch: (url, init) => globalThis.fetch(url, init) },
      });
    const first = store(S3_BUCKET);
    const second = store(SECOND_BUCKET);
    const name = 'portraits/river.svg';
    const read = async (environment: ReturnType<typeof store>) => {
      const picture = await environment.get(name);
      if (!picture) throw new Error('Missing picture in its own environment');
      return new Response(picture.body).text();
    };
    const river = '<svg><title>River</title></svg>';
    const forest = '<svg><title>Forest</title></svg>';
    await first.put(name, new TextEncoder().encode(river), 'image/svg+xml');
    expect(await second.head(name)).toBe(false);
    await second.put(name, new TextEncoder().encode(forest), 'image/svg+xml');
    expect(await read(first)).toBe(river);
    expect(await read(second)).toBe(forest);
    await first.delete(name);
    expect(await first.head(name)).toBe(false);
    expect(await read(second)).toBe(forest);
    await second.delete(name);
  });

  // regression: s3-contract-shared-namespace
  test('an earlier test or concurrent run cannot add k to a fresh listing', async () => {
    expect(new URL(s3Config.endpoint).hostname).toBe('localhost');
    await createStore().put('k', new Uint8Array([1]), 'text/plain');
    const next = createStore();
    for (const key of ['b', 'a/x', 'a/y']) {
      await next.put(key, new Uint8Array([1]), 'text/plain');
    }
    expect(await next.listKeys()).toEqual(['a/x', 'a/y', 'b']);
  });
});

afterAll(async () => {
  await handle.stop();
});
