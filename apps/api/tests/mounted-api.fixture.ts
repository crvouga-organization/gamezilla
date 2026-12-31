import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createRecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import { composeSubServers } from '@product/app-module-shared/compose-server';
import { createServer } from '@product/app-root-server/create-server';
import type { ServerEnv } from '@product/app-root-shared/server-env';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { APP } from '@product/app-shell-shared/app-subs';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';

export const noRooms: Parameters<typeof appSubServers>[0]['rooms'] = {
  read: () => Promise.reject(new Error('no rooms in this test')),
  hasAuthority: () => Promise.reject(new Error('no rooms in this test')),
  setAvailability: () => Promise.reject(new Error('no rooms in this test')),
  send: () => Promise.reject(new Error('no rooms in this test')),
  disconnect: () => Promise.reject(new Error('no rooms in this test')),
  sendAndDisconnect: () => Promise.reject(new Error('no rooms in this test')),
  eraseIdentity: () => Promise.reject(new Error('no rooms in this test')),
};

export function mountedEnv(): ServerEnv {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  let ids = 0;
  return {
    clock,
    timers,
    createId: () => `id-${++ids}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: () => Promise.reject(new Error('no database in this test')),
    events: null,
    kv: null,
    blob: new ObjectStoreImplInMemory(),
    billing: null,
    secrets: createRecordSecretStore({
      DATABASE_URL: 'postgresql://example.test/none',
      API_URL: 'https://api.example.test',
      AUTH_SECRET: 'a'.repeat(48),
    }),
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: 'standard',
    serverUrl: 'https://api.example.test',
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no network in this test')),
  };
}

export async function mountedApi() {
  return await createServer(mountedEnv(), {
    app: APP,
    servers: composeSubServers(
      appSubServers({ billing: null, rooms: noRooms })
    ),
  });
}
