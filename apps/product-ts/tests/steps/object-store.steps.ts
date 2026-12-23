// @io-wall-ok random

import { expect } from 'bun:test';
import { PRODUCT_CONFIG } from '@libs/db-shared-ts/product-config';
import { ENV_FILES } from '@libs/infra-shared-ts/envs';
import { envResourceNames } from '@libs/infra-shared-ts/naming';
import { createS3ObjectStore } from '@pkgs/object-store-s3-server-ts/impl-s3';
import { S3SecretName } from '@pkgs/object-store-s3-shared-ts/s3-config';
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
    region: (() => {
      const region = process.env[S3SecretName.region]?.trim();
      return region !== undefined && region.length > 0 ? region : 'auto';
    })(),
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
