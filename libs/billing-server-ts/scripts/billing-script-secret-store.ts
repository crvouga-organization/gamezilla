// @io-wall-ok environment
import { setSecret } from '@libs/secrets-server-ts/secrets-io';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { createCachingSecretStore } from '@pkgs/secret-store-shared-ts/caching-secret-store';
import { createEnvSecretStore } from '@pkgs/secret-store-shared-ts/impl-env';
import type { SecretStore } from '@pkgs/secret-store-shared-ts/interface';

export type CreateBillingScriptSecretStoreOptions = {
  readonly fetchFn: HttpClient['fetch'];
  readonly now: () => number;
};

export function createBillingScriptSecretStore(
  options: CreateBillingScriptSecretStoreOptions
): Promise<SecretStore> {
  return new Promise<SecretStore>((resolve) => {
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
    resolve(
      createCachingSecretStore(store, {
        ttlMs: 60_000,
        now: options.now,
      })
    );
  });
}
