import { appObjectStoreRootPrefix } from '@product/infra-storage-shared/scope';
import { present } from '@platform/assert-shared/present';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { S3SecretName } from '@platform/object-store-s3-shared/s3-config';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import { lazyS3ObjectStore } from './lazy-object-store';
import { createSharedDataStore } from './shared-data-store';
import { SharedObjectStore } from './shared-object-store';

const S3_SECRET_NAMES = [
  S3SecretName.accessKeyId,
  S3SecretName.secretAccessKey,
  S3SecretName.bucket,
  S3SecretName.endpoint,
  S3SecretName.region,
] as const;

export type CreateApiObjectStoreOptions = {
  readonly secretsEnv?: string | null;
  readonly now: () => number;
  readonly http: HttpClient;
  readonly requireCredentials?: boolean;
};

export async function createApiObjectStore(
  secretStore: SecretStore,
  options: CreateApiObjectStoreOptions
): Promise<ObjectStore> {
  return new SharedObjectStore(
    await createEnvironmentObjectStore(secretStore, options),
    await createSharedDataStore(secretStore, options.http)
  );
}

async function createEnvironmentObjectStore(
  secretStore: SecretStore,
  options: CreateApiObjectStoreOptions
): Promise<ObjectStore> {
  const log = createLogger({ name: 'api-object-store', now: options.now });
  const secrets = await secretStore.getOptionalMany(S3_SECRET_NAMES);
  const missing = S3_SECRET_NAMES.filter((name) => secrets[name] === null);

  if (missing.length > 0) {
    if (options.requireCredentials === true) {
      throw new Error(
        `S3 credentials required but missing: ${missing.join(', ')}. ` +
          'Run under `bun run product/infrastructure/infra-secrets-server/scripts/secrets-run.ts` with SECRETS_ENV=dev.'
      );
    }
    log.warn('S3 credentials missing — using in-memory object store', {
      missing,
    });
    return new ObjectStoreImplInMemory();
  }

  return lazyS3ObjectStore({
    accessKeyId: present(
      secrets[S3SecretName.accessKeyId],
      'secrets[S3SecretName.accessKeyId]'
    ).readSecretValue(),
    secretAccessKey: present(
      secrets[S3SecretName.secretAccessKey],
      'secrets[S3SecretName.secretAccessKey]'
    ).readSecretValue(),
    bucket: present(
      secrets[S3SecretName.bucket],
      'secrets[S3SecretName.bucket]'
    ).readSecretValue(),
    endpoint: present(
      secrets[S3SecretName.endpoint],
      'secrets[S3SecretName.endpoint]'
    ).readSecretValue(),
    region: present(
      secrets[S3SecretName.region],
      'secrets[S3SecretName.region]'
    ).readSecretValue(),
    rootPrefix: appObjectStoreRootPrefix(),
    http: options.http,
  });
}
