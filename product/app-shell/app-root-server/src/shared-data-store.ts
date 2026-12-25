import { present } from '@platform/assert-shared/present';
import type { HttpClient } from '@platform/http-client-shared/types';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import { SHARED_DATA_SECRET_NAMES } from '@product/app-root-shared/secret-names';
import { appObjectStoreRootPrefix } from '@product/infra-storage-shared/scope';
import { lazyS3ObjectStore } from './lazy-object-store';

export async function createSharedDataStore(
  secrets: SecretStore,
  http: HttpClient
) {
  const values = await secrets.getOptionalMany(SHARED_DATA_SECRET_NAMES);
  if (SHARED_DATA_SECRET_NAMES.some((name) => values[name] === null))
    return null;
  const read = (name: (typeof SHARED_DATA_SECRET_NAMES)[number]) =>
    present(values[name], 'values[name]').readSecretValue();
  return lazyS3ObjectStore({
    bucket: read('SHARED_DATA_BUCKET'),
    endpoint: read('SHARED_DATA_ENDPOINT'),
    region: read('SHARED_DATA_REGION'),
    accessKeyId: read('SHARED_DATA_ACCESS_KEY_ID'),
    secretAccessKey: read('SHARED_DATA_SECRET_ACCESS_KEY'),
    rootPrefix: appObjectStoreRootPrefix(),
    http,
  });
}
