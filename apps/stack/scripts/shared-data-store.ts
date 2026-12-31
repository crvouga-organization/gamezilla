// @io-wall-ok environment

import type { HttpClient } from '@platform/http-client-shared/types';
import { createS3ObjectStore } from '@platform/object-store-s3-server/impl-s3';
import { appObjectStoreRootPrefix } from '@product/infra-storage-shared/scope';

export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

export function sharedDataStore(http: HttpClient, maxAttempts = 1) {
  return createS3ObjectStore({
    bucket: requiredEnv('SHARED_DATA_BUCKET'),
    endpoint: requiredEnv('SHARED_DATA_ENDPOINT'),
    region: requiredEnv('SHARED_DATA_REGION'),
    accessKeyId: requiredEnv('SHARED_DATA_ACCESS_KEY_ID'),
    secretAccessKey: requiredEnv('SHARED_DATA_SECRET_ACCESS_KEY'),
    rootPrefix: appObjectStoreRootPrefix(),
    http,
    maxAttempts,
  });
}
