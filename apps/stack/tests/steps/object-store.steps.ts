// @io-wall-ok random

import { expect } from 'bun:test';
import { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';
import { S3SecretName } from '@platform/object-store-s3-shared/s3-config';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import { PRODUCT_CONFIG } from '@product/infra-storage-shared/product-config';
import { Then } from './define';
import { requireSecret } from './live-world';

Then(
  "this environment keeps its uploads apart from every other environment's",
  (w) => {
    const buckets = Object.values(ENV_FILES).map(
      (env) => envResourceNames(env).bucket
    );
    expect(buckets.length).toBeGreaterThan(0);
    expect(new Set(buckets).size).toBe(buckets.length);
    expect(requireSecret(S3SecretName.bucket)).toBe(
      envResourceNames(w.deployed()).bucket
    );
  }
);

Then('the app can keep an upload, show it again and remove it', async (w) => {
  const store = createS3ObjectStore({
    accessKeyId: requireSecret(S3SecretName.accessKeyId),
    secretAccessKey: requireSecret(S3SecretName.secretAccessKey),
    bucket: requireSecret(S3SecretName.bucket),
    endpoint: requireSecret(S3SecretName.endpoint),
    region: process.env[S3SecretName.region]?.trim() || 'auto',
    rootPrefix: `${PRODUCT_CONFIG.objectStore.namespace}/`,
    http: w.http,
  });
  const key = 'health/' + crypto.randomUUID() + '.txt';
  const bytes = new TextEncoder().encode('health');
  await store.put(key, bytes, 'text/plain');
  try {
    const stored = await store.get(key);
    expect(stored).not.toBeNull();
    expect(await new Response(stored?.body).text()).toBe('health');
  } finally {
    await store.delete(key);
  }
  expect(await store.head(key)).toBe(false);
});

Then(
  'a missing spoken upload answers not found instead of failing',
  async (w) => {
    const response = await w.http.fetch(
      `${w.origins.api}/api/tts/audio/00000000000000000000000000000000.mp3`
    );
    await response.body?.cancel();
    expect(response.status).toBe(404);
  }
);
