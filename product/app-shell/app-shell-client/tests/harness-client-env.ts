import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { appExampleEnv } from '@product/app-root-client/app-env.example';
import { createHarnessServerFetch } from '@product/app-root-client/app-server.example';
import {
  createAppBearerTokenStore,
  createSecureStoreAuthClientStorage,
} from '@product/app-root-shared/auth-client-storage';

const HARNESS_SERVER_URL = 'https://harness-api.invalid';

export type HarnessClientEnvOptions = {
  readonly seed?: number | bigint | string | undefined;
  readonly serverUrl?: string | undefined;
};

export type HarnessClientEnv = {
  readonly env: ClientEnv;
  readonly session: Session;
  readonly requests: readonly string[];
  readonly dispose: () => Promise<void>;
};

function seedToBigInt(seed: number | bigint | string): bigint {
  if (typeof seed === 'bigint') return seed;
  if (typeof seed === 'number') return BigInt(Math.trunc(seed));
  let hash = 0n;
  for (const ch of seed)
    hash = (hash * 31n + BigInt(ch.codePointAt(0) ?? 0)) & 0xffffffffffffn;
  return hash === 0n ? 1n : hash;
}

export async function harnessClientEnv(
  options?: HarnessClientEnvOptions
): Promise<HarnessClientEnv> {
  const seed = options?.seed ?? 1;
  const serverUrl = options?.serverUrl ?? HARNESS_SERVER_URL;
  const session = await virtualTimeRuntime().open(seed);
  const { clock, timers, createId, random } = session.ports;
  const server = createHarnessServerFetch(serverUrl, () => clock.now());
  const device = appExampleEnv({
    clock,
    timers,
    createId,
    random,
    seed: seedToBigInt(seed),
    serverUrl,
    server: server.fetch,
    authClient: (secureStorage) => (http) =>
      createInhouseAuthClient({
        baseURL: serverUrl,
        clock,
        timers,
        fetch: http,
        bearerStore: createAppBearerTokenStore(
          createSecureStoreAuthClientStorage(secureStorage)
        ),
        openAuthSession: () => Promise.resolve({ type: 'cancel' }),
        callbackUrl: `${serverUrl}/sso-callback`,
      }),
  });

  return {
    env: device.env,
    session,
    requests: server.requests,
    dispose: async () => {
      await device.dispose();
      await session.dispose();
    },
  };
}
