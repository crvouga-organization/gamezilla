import { describe, expect, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { ROOM_ENDED } from '@product/app-module-shared/room-schema';
import type { RoomGrantsCtx } from '@product/app-module-shared/server';
import { createRoomApp } from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  INSTALL_ID,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  strangersSqlClient,
} from './room-gateway.fixture';

const TOPIC = 'space:the-space';

type Asked = (ctx: RoomGrantsCtx) => Promise<boolean>;

async function askWith(
  grants: readonly string[],
  roomEnded: Asked
): Promise<Response> {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const app = createRoomApp(
    () => Promise.resolve(grants),
    undefined,
    roomEnded
  );
  return apiRequestAsyncLocalStorage.run(
    requestStore(
      time,
      strangersSqlClient,
      new SessionAuth(NO_BEARER_AUTH_SERVER, time)
    ),
    async () =>
      app.request(
        `/room?topic=${encodeURIComponent(TOPIC)}&anonId=${INSTALL_ID}`,
        {},
        { ROOM: recordingRoomHost().ROOM }
      )
  );
}

describe('room gateway: why a device is refused', () => {
  test('a device refused because the space has stopped hears that', async () => {
    const asked: RoomGrantsCtx[] = [];
    const response = await askWith([], (ctx) => {
      asked.push(ctx);
      return Promise.resolve(true);
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: ROOM_ENDED });
    expect(asked.map((ctx) => [ctx.topic, ctx.actor.memberId])).toEqual([
      [TOPIC, INSTALL_ID],
    ]);
  });

  test.each([
    ['the space goes on', () => Promise.resolve(false)],
    ['nobody can tell', () => Promise.reject(new Error('db down'))],
  ])('a refusal keeps its own reason when %s', async (_case, roomEnded) => {
    const response = await askWith([], roomEnded);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'not in the space' });
  });

  test('a device in the space is admitted without asking whether it ended', async () => {
    const response = await askWith(['spaces:participate'], () => {
      throw new Error('an admitted device needs no reason');
    });
    expect(response.status).toBe(204);
  });
});
