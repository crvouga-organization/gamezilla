// @io-wall-ok clock timers
import { expect, test } from 'bun:test';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { assertRoomModuleName } from '@platform/room-shared/types';
import {
  createRoomServerDurableObject,
  needsTurnGameRulesForService,
  type RoomUsageSummary,
} from '@product/room-app-server/create-room-server-durable-object';
import {
  createLazyRoomServerDurableObject,
  type DurableObjectClass,
  type DurableObjectInstance,
  type DurableObjectInstanceState,
} from '@product/room-app-server/lazy-room-server-durable-object';
import {
  ApplySpaceMembership,
  ApplySpaceRestrictions,
  ObserveSpacePresence,
} from '@product/spaces-shared/space-service-command';

function fakeState(
  socketsByTag: Readonly<Record<string, readonly WebSocket[]>> = {}
): DurableObjectInstanceState {
  return {
    acceptWebSocket: () => {},
    getWebSockets: (tag) =>
      tag === undefined
        ? Object.values(socketsByTag).flat()
        : [...(socketsByTag[tag] ?? [])],
    storage: {
      get: async () => undefined,
      put: async () => {},
      delete: async () => false,
      deleteAll: async () => {},
      list: async () => new Map(),
      transaction: async (body) =>
        body({
          get: async () => undefined,
          put: async () => {},
          delete: async () => false,
          list: async () => new Map(),
        }),
    },
    blockConcurrencyWhile: async (fn) => fn(),
    waitUntil: () => {},
  };
}

function makeFakeRoomClass(
  calls: string[],
  fetchBody: string
): DurableObjectClass<Record<string, never>> {
  return class FakeRoom implements DurableObjectInstance {
    async fetch(request: Request): Promise<Response> {
      calls.push(`fetch:${new URL(request.url).pathname}`);
      return new Response(fetchBody);
    }
    async alarm(): Promise<void> {
      calls.push('alarm');
    }
    async webSocketMessage(
      _ws: WebSocket,
      message: string | ArrayBuffer
    ): Promise<void> {
      calls.push(`message:${String(message)}`);
    }
    async webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
      calls.push(`error:${String(error)}`);
    }
    webSocketClose(_ws: WebSocket, code: number, reason: string): void {
      calls.push(`close:${String(code)}:${reason}`);
    }
  };
}

test('lazy RoomServer loads its implementation once on first room call and delegates every lifecycle hook', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    return makeFakeRoomClass(calls, 'ok');
  });

  expect(loads).toBe(0);
  const room = new LazyRoom(fakeState(), {});
  expect(loads).toBe(0);

  const socket = Object.create(null);
  await room.webSocketClose?.(socket, 1000, 'idle');
  expect(loads).toBe(0);

  const res = await room.fetch(new Request('https://room.internal/room'));
  expect(await res.text()).toBe('ok');
  await room.alarm?.();
  await room.webSocketMessage?.(socket, 'hi');
  await room.webSocketError?.(socket, 'boom');
  await room.webSocketClose?.(socket, 1000, 'done');

  expect(loads).toBe(1);
  expect(calls).toEqual([
    'fetch:/room',
    'alarm',
    'message:hi',
    'error:boom',
    'close:1000:done',
  ]);
});

test('lazy RoomServer retries loading if an earlier load rejected', async () => {
  let attempts = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient');
    return makeFakeRoomClass(calls, 'recovered');
  });

  const room = new LazyRoom(fakeState(), {});
  await expect(
    room.fetch(new Request('https://room.internal/'))
  ).rejects.toThrow('transient');
  const recovered = await room.fetch(new Request('https://room.internal/'));
  expect(await recovered.text()).toBe('recovered');
  expect(attempts).toBe(2);
});

function serviceRequest(
  moduleName: string,
  topic: string,
  body: Record<string, unknown>
): Request {
  return new Request(
    `https://room-service/room-service?module=${encodeURIComponent(moduleName)}&topic=${encodeURIComponent(topic)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

test('cold lazy RoomServer answers authority and disconnect without loading room runtime when no sockets are attached', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    return makeFakeRoomClass(calls, 'loaded');
  });

  const room = new LazyRoom(fakeState(), {});

  const authority = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'authority' })
  );
  expect(authority.status).toBe(200);
  expect(await authority.json()).toEqual({ authority: false });

  const disconnectOne = await room.fetch(
    serviceRequest('space', 'space:abandoned', {
      operation: 'disconnect',
      identity: 'alice',
    })
  );
  expect(disconnectOne.status).toBe(204);

  const disconnectAll = await room.fetch(
    serviceRequest('space', 'space:abandoned', {
      operation: 'disconnect',
      identity: null,
    })
  );
  expect(disconnectAll.status).toBe(204);
  expect(loads).toBe(0);
  expect(calls).toEqual([]);

  const read = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'read' })
  );
  expect(await read.text()).toBe('loaded');
  expect(loads).toBe(1);

  const warmAuthority = await room.fetch(
    serviceRequest('space', 'space:abandoned', { operation: 'authority' })
  );
  expect(await warmAuthority.text()).toBe('loaded');
  expect(calls).toEqual(['fetch:/room-service', 'fetch:/room-service']);
});

test('cold lazy RoomServer delegates authority checks when a hibernated socket is attached', async () => {
  let loads = 0;
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () => {
    loads += 1;
    return makeFakeRoomClass(calls, JSON.stringify({ authority: true }));
  });

  const socket: WebSocket = Object.create(null);
  const room = new LazyRoom(fakeState({ space: [socket] }), {});
  const response = await room.fetch(
    serviceRequest('space', 'space:live', { operation: 'authority' })
  );
  expect(await response.json()).toEqual({ authority: true });
  expect(loads).toBe(1);
  expect(calls).toEqual(['fetch:/room-service']);
});

type Seat = Readonly<Record<string, unknown>>;

function hibernated(seat: Seat): WebSocket {
  return Object.assign(Object.create(null), {
    deserializeAttachment: () => ({
      moduleName: 'chess-match',
      topic: 'chess-match:asleep',
      identity: 'alice',
      grants: [],
      ...seat,
    }),
  });
}

async function whoHearsThatSomeoneLeft(
  leaving: WebSocket,
  sockets: readonly WebSocket[]
): Promise<readonly string[]> {
  const calls: string[] = [];
  const LazyRoom = createLazyRoomServerDurableObject(async () =>
    makeFakeRoomClass(calls, 'ok')
  );
  const room = new LazyRoom(fakeState({ 'chess-match': sockets }), {});
  await room.webSocketClose?.(leaving, 1001, 'gone');
  return calls;
}

test('a sleeping room wakes up when somebody leaves another person behind', async () => {
  const alice = hibernated({ identity: 'alice' });
  const bob = hibernated({ identity: 'bob' });
  for (const left of [[bob], [alice, bob]])
    expect(await whoHearsThatSomeoneLeft(alice, left)).toEqual([
      'close:1001:gone',
    ]);
});

test('a sleeping room wakes up when the last person takes unsaved entries with them', async () => {
  const alice = hibernated({ held: { after: 4, entries: [] } });
  for (const left of [[], [alice]])
    expect(await whoHearsThatSomeoneLeft(alice, left)).toEqual([
      'close:1001:gone',
    ]);
});

test('a sleeping room sleeps on when the last person leaves and everything is saved', async () => {
  const alice = hibernated({});
  for (const left of [[], [alice]])
    expect(await whoHearsThatSomeoneLeft(alice, left)).toEqual([]);
});

test('needsTurnGameRulesForService skips eager turn-game lexicon loading for space service and match room commands', () => {
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ApplySpaceMembership.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ApplySpaceRestrictions.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: ObserveSpacePresence.type,
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'chess-match',
      operation: 'send',
      commandType: 'chess-match/game-changed',
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'read',
    })
  ).toBe(false);
  expect(
    needsTurnGameRulesForService({
      moduleName: 'space',
      operation: 'send',
      commandType: 'game-session/play-turn',
    })
  ).toBe(true);
});

test('createRoomServerDurableObject forwards onUsageSummary to the room adapter', async () => {
  const summaries: RoomUsageSummary[] = [];
  const RoomServer = createRoomServerDurableObject(
    {
      clock: wallClock,
      timers: wallTimers,
      createId: () => 'id-1',
      random: () => 0.5,
      seed: 1n,
    },
    () => ({ flushWith: () => undefined }),
    (summary) => summaries.push(summary)
  );
  const socket = Object.assign(
    hibernated({
      connId: 'conn-1',
      identityRaw: 'alice',
      clientId: 'client-1',
      moduleName: 'space',
      schemaVersion: '2',
      topic: 'space:usage-forward',
      traceparent: null,
      grants: [],
    }),
    {
      send: () => undefined,
      close: () => undefined,
      serializeAttachment: () => undefined,
    }
  );
  const room = new RoomServer(fakeState({ space: [socket] }), {});
  await room.webSocketClose?.(socket, 1000, 'bye');
  expect(summaries).toHaveLength(1);
  expect(summaries[0]?.event).toBe('room.usage_summary');
  expect(summaries[0]?.moduleName).toBe(assertRoomModuleName('space'));
  expect(summaries[0]?.trigger).toBe('last_detach');
  expect(summaries[0]?.hibernationRestores).toBe(1);
});
