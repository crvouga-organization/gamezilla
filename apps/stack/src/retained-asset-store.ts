import type { HttpClient } from '@platform/http-client-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { ApiWorkerEnv } from '@product/app-root-shared/env';
import { NAMESPACE } from '@product/product-identity-shared/product-identity';

export async function retainedAssetStore(
  env: ApiWorkerEnv,
  http: HttpClient,
  maxAttempts = 1,
  prefix:
    | 'release-assets'
    | 'mobile-updates'
    | 'public-content' = 'release-assets'
): Promise<ObjectStore | null> {
  const {
    S3_ACCESS_KEY_ID: accessKeyId,
    S3_SECRET_ACCESS_KEY: secretAccessKey,
    S3_BUCKET: bucket,
    S3_ENDPOINT: endpoint,
    S3_REGION: region,
  } = env;
  if (!accessKeyId || !secretAccessKey || !bucket || !endpoint || !region)
    return null;
  const { createS3ObjectStore } = await import(
    '@platform/object-store-s3-server/impl-s3'
  );
  return createS3ObjectStore({
    accessKeyId,
    secretAccessKey,
    bucket,
    endpoint,
    region,
    rootPrefix: `${NAMESPACE}/${prefix}/`,
    http,
    maxAttempts,
  });
}
