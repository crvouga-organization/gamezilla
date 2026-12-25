import { createCachingSecretStore } from '@platform/secret-store-shared/caching-secret-store';
import { createEnvSecretStore } from '@platform/secret-store-shared/impl-env';
import type { SecretStore } from '@platform/secret-store-shared/interface';

export function createApiSecretStore(
  env: Readonly<Record<string, string | undefined>>,
  now: () => number
): SecretStore {
  return createCachingSecretStore(createEnvSecretStore(env), {
    ttlMs: 300_000,
    now,
  });
}
