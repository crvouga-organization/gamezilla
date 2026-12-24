import { createClient } from '@product/app-root-client/create-client';
import { createInMemoryClientPorts } from '@product/app-root-client/in-memory-client-ports';
import { wallClientEnv } from '@product/app-root-client/wall-client-env';
import { wallOfflineNetworkController } from '@product/app-root-client/wall-offline-network';
import { DEVICE_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { wallSpaceRoomTransport } from '@product/spaces-client/wall-room-transport';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@platform/browser-client/web-storage-area';
import { clearPrefix } from '@platform/browser-shared/storage-area';
import { globalHttpFetch } from '@platform/http-client-shared/global';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createSolidDomDriver } from '@platform/ui-testing-solid-dom-client/solid-dom-driver';
import { memoryHistory } from '@solidjs/router';
import { type RecordingInput, recordedUi } from './recorded-ui';

export async function createApplicationHost(
  input: RecordingInput & {
    origin: string;
    deviceId: string;
  }
) {
  for (const area of [deviceStorageArea, tabStorageArea]) clearPrefix(area, '');
  const devicePorts = createInMemoryClientPorts();
  const offline = wallOfflineNetworkController();
  await offline.ready();
  const wall = wallClientEnv({
    http: { fetch: globalHttpFetch },
    serverUrl: input.origin,
    room: wallSpaceRoomTransport(globalHttpFetch),
    objectStore: devicePorts.objectStore,
    offline,
  });
  const realmFrames = wall.frame;
  const env = Object.assign(wall, devicePorts, {
    frame: realmFrames,
    openSqlClient: async () => {
      const db = SqlClientImplBunSqlite.openMemory();
      await db.connect();
      return db;
    },
    emailSignIn: true,
  });
  await env.secureStorage.write(DEVICE_ID_KEY, input.deviceId);
  const client = createClient(env, {
    subs: APP_SUB_CLIENTS,
    loadApp: async () => APP,
    offlineController: offline,
  });
  const history = memoryHistory();
  const raw = createSolidDomDriver({
    clock: env.clock,
    document,
    pump: () =>
      new Promise<void>((resolve) => env.timers.setTimeout(resolve, 1)),
    defaultTimeoutMs: 15_000,
    harness: {
      createRoot: () => () => <client.App embedded history={history} />,
    },
  });
  const driver = recordedUi(raw, env.clock, input);
  return {
    driver,
    client,
    env,
    history,
    async close() {
      await driver.close();
      await client.close();
    },
  };
}
