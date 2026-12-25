// @io-wall-ok environment

import type { HttpClient } from '@platform/http-client-shared/types';
import { createCachingSecretStore } from '@platform/secret-store-shared/caching-secret-store';
import { createEnvSecretStore } from '@platform/secret-store-shared/impl-env';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import { setSecret } from '@product/infra-secrets-server/secrets-io';

export type CreateBillingScriptSecretStoreOptions = {
  readonly fetchFn: HttpClient['fetch'];
  readonly now: () => number;
};

export async function createBillingScriptSecretStore(
  options: CreateBillingScriptSecretStoreOptions
): Promise<SecretStore> {
  const envStore = createEnvSecretStore(process.env);
  const store: SecretStore = {
    getRequired: (name) => envStore.getRequired(name),
    getOptional: (name) => envStore.getOptional(name),
    getRequiredMany: (names) => envStore.getRequiredMany(names),
    getOptionalMany: (names) => envStore.getOptionalMany(names),
    setSecret: async (name, value) => {
      process.env[name] = value;
      await setSecret(name, value);
    },
  };
  return createCachingSecretStore(store, {
    ttlMs: 60_000,
    now: options.now,
  });
}
