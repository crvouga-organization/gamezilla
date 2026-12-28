import { expect, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createRoomApp } from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  unusedSqlClient,
} from './room-gateway.fixture';

async function askWithoutDatabase(headers: Record<string, string>) {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const host = recordingRoomHost();
  const app = createRoomApp(async ({ actor }) =>
    actor.accountId === ACCOUNT_ID ? ['spaces:participate'] : ['spaces:join']
  );
  const response = await apiRequestAsyncLocalStorage.run(
    requestStore(
      time,
      unusedSqlClient,
      new SessionAuth(NO_BEARER_AUTH_SERVER, time)
    ),
    async () =>
      app.request(
        `/room?topic=space%3Athe-space&anonId=${INSTALL_ID}`,
        { headers },
        { ROOM: host.ROOM }
      )
  );
  return { status: response.status, connected: host.forwarded.length };
}

// regression: failed-lookup-answered-for-a-stranger
test.each([
  ['asking whether they may enter', {}],
  ['connecting', { upgrade: 'websocket' }],
])(
  'a guest whose account could not be looked up while %s is not answered as a stranger',
  async (_moment, headers) => {
    expect(await askWithoutDatabase(headers)).toEqual({
      status: 500,
      connected: 0,
    });
  }
);
