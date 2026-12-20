import { describe, expect, test } from 'bun:test';
import { createDurableObjectAdapter } from '@pkgs/room-adapter-durable-object-server-ts/adapter';
import type { DurableObjectInstanceState } from '@pkgs/room-adapter-durable-object-shared-ts/types';
import { gameRoomModule } from '@pkgs/room-root-harness-ts/game-room';
import { MAX_CLIENT_FRAME_BYTES } from '@pkgs/room-root-shared-ts/bounds';
import { fakeHibernatableSocket, type SocketClose } from './fake-socket';
import { MemoryKv } from './memory-kv';

function roomObject(
  sockets: readonly WebSocket[] = [],
  schemaVersion?: string
) {
  const state: DurableObjectInstanceState = {
    storage: new MemoryKv(),
    acceptWebSocket: () => undefined,
    getWebSockets: () => [...sockets],
    blockConcurrencyWhile: (fn) => fn(),
    waitUntil: () => undefined,
  };
  const RoomObject = createDurableObjectAdapter({
    modules: [
      schemaVersion === undefined
        ? gameRoomModule
        : {
            ...gameRoomModule,
            connections: { ...gameRoomModule.connections, schemaVersion },
          },
    ],
    clock: { now: () => 1 },
    createId: () => 'generated-id',
    telemetry: () => ({ flushWith: () => undefined }),
  });
  return new RoomObject(state, {});
}

function upgrade(identity: string): Request {
  return new Request('https://room.test/?topic=topic-1&module=game-room', {
    headers: { Upgrade: 'websocket', 'x-actor-id': identity },
  });
}

describe('room Durable Object: hostile input', () => {
  test('an incompatible socket never joins the room or receives a restored roster', async () => {
    const sent: unknown[] = [];
    const closed: SocketClose[] = [];
    const attachment = {
      connId: 'old',
      identityRaw: 'bob',
      moduleName: gameRoomModule.name,
      topic: 'topic-1',
      traceparent: null,
    };
    const old = fakeHibernatableSocket(attachment, sent, closed);
    const received: unknown[] = [];
    const current = fakeHibernatableSocket(
      {
        ...attachment,
        connId: 'new',
        identityRaw: 'alice',
        schemaVersion: '2',
      },
      received
    );
    const room = roomObject([old, current], '2');
    const response = await room.fetch(upgrade('bob'));
    expect(response.status).toBe(426);
    expect(await response.json()).toEqual({ error: 'upgrade_required' });
    expect(closed).toEqual([{ code: 4002, reason: 'upgrade_required' }]);
    expect(sent).toEqual([]);
    expect(received).toMatchObject([{ kind: 'roster' }]);
  });

  test.each(['room:scheduler', 'room:presence', 'room-service'])(
    'an upgrade claiming the reserved identity %p is refused',
    async (identity) => {
      const response = await roomObject().fetch(upgrade(identity));
      expect(response.status).toBe(403);
    }
  );

  test('a frame over the platform message limit closes the socket and is never parsed', async () => {
    // regression: room-oversize-frame-parsed
    const closed: { code?: number | undefined; reason?: string | undefined }[] =
      [];
    const ws = fakeHibernatableSocket(
      {
        connId: 'conn-alice',
        identityRaw: 'alice',
        clientId: 'client-alice',
        moduleName: gameRoomModule.name,
        topic: 'topic-1',
        traceparent: null,
      },
      [],
      closed
    );
    await roomObject([ws]).webSocketMessage?.(
      ws,
      '"'.padEnd(MAX_CLIENT_FRAME_BYTES + 2, 'x')
    );
    expect(closed).toEqual([{ code: 1009, reason: 'frame too large' }]);
  });
});
