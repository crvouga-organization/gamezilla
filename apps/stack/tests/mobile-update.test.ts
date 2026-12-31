// @io-wall-ok network
import { expect, test } from 'bun:test';
import worker, { type AppWorkerEnv } from '@apps/stack/worker';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import {
  S3_ACCESS_KEY_ID,
  S3_BUCKET,
  S3_REGION,
  S3_SECRET_ACCESS_KEY,
  startS3Server,
} from '@platform/s3-server/s3-server';
import { retainedAssetStore } from '../src/retained-asset-store';

const context = {
  waitUntil: (_promise: Promise<unknown>) => undefined,
  passThroughOnException: () => undefined,
};
const WEB_APP = 'https://www-dev.example.test';
const ZIP = new Uint8Array([0x50, 0x4b, 3, 4]);

async function seed(env: AppWorkerEnv) {
  const mobile = await retainedAssetStore(
    env,
    createGlobalHttpClient(),
    1,
    'mobile-updates'
  );
  if (!mobile) throw new Error('Expected mobile store');
  const archive = 'assets/mobile-' + 'a'.repeat(64) + '.zip';
  await mobile.put(archive, ZIP, 'application/zip');
  const manifest = {
    version: '0.9.0+abc',
    url: WEB_APP + '/' + archive,
    checksum: 'a'.repeat(64),
  };
  await mobile.put(
    'mobile-update/0.9.0.json',
    new TextEncoder().encode(JSON.stringify(manifest)),
    'application/json'
  );
  return manifest;
}

test('installed clients read S3 updates without a web release and retain earlier version URLs', async () => {
  const s3 = await startS3Server();
  try {
    const requested: string[] = [];
    const env: AppWorkerEnv = {
      ASSETS: {
        fetch: async (request) => {
          requested.push(request.url);
          return new Response(null, { status: 404 });
        },
      },
      S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY,
      S3_BUCKET,
      S3_REGION,
      S3_ENDPOINT: s3.endpoint,
    };
    const manifest = await seed(env);
    const response = await worker.fetch(
      new Request(WEB_APP + '/api/mobile-update/0.9.0', {
        method: 'POST',
        body: 'private device data',
      }),
      env,
      context
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(manifest);
    expect(requested).toEqual([]);
    const zip = await worker.fetch(new Request(manifest.url), env, context);
    expect(zip.headers.get('content-type')).toBe('application/zip');
    expect(zip.headers.get('cache-control')).toContain('immutable');
    expect(await zip.bytes()).toEqual(ZIP);
    const head = await worker.fetch(
      new Request(manifest.url, { method: 'HEAD' }),
      env,
      context
    );
    expect(head.body).toBeNull();
    expect(head.headers.get('content-length')).toBe(String(ZIP.length));
    const other = await worker.fetch(
      new Request(WEB_APP + '/api/mobile-update/1.0.0', { method: 'POST' }),
      env,
      context
    );
    expect(other.status).toBe(404);
    const legacy = await retainedAssetStore(env, createGlobalHttpClient());
    if (!legacy) throw new Error('Expected retained store');
    const old = 'mobile-' + 'b'.repeat(64) + '.zip';
    await legacy.put(old, ZIP, 'application/zip');
    const previous = await worker.fetch(
      new Request(WEB_APP + '/assets/' + old),
      env,
      context
    );
    expect(await previous.bytes()).toEqual(ZIP);
  } finally {
    await s3.stop();
  }
});

test('a mixed native lane or archive pointer is retryable and never installed', async () => {
  const s3 = await startS3Server();
  try {
    const env: AppWorkerEnv = {
      ASSETS: {
        fetch: async () => {
          throw new Error('unexpected fallback');
        },
      },
      S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY,
      S3_BUCKET,
      S3_REGION,
      S3_ENDPOINT: s3.endpoint,
    };
    const manifest = await seed(env);
    const mobile = await retainedAssetStore(env, createGlobalHttpClient(), 1, {
      lane: '0.9.0',
    });
    if (!mobile) throw new Error('Expected mobile store');
    for (const bad of [
      { ...manifest, version: '1.0.0+abc' },
      { ...manifest, checksum: 'b'.repeat(64) },
      {
        ...manifest,
        url: manifest.url.replace(WEB_APP, 'https://other.example.test'),
      },
    ]) {
      const previous = await mobile.get('mobile-update/0.9.0.json');
      await previous?.body.cancel();
      if (!previous?.etag) throw new Error('Expected descriptor revision');
      await mobile.put(
        'mobile-update/0.9.0.json',
        new TextEncoder().encode(JSON.stringify(bad)),
        'application/json',
        previous.etag
      );
      const result = await worker.fetch(
        new Request(WEB_APP + '/api/mobile-update/0.9.0', { method: 'POST' }),
        env,
        context
      );
      expect(result.status).toBe(503);
      expect(result.headers.get('cache-control')).toBe('no-store');
    }
  } finally {
    await s3.stop();
  }
});
