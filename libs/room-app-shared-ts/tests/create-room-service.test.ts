import { expect, test } from 'bun:test';
import {
  createRoomService,
  type RoomAuthorityIndex,
} from '@libs/room-app-shared-ts/create-room-service';
import { localRoomService } from '@libs/room-app-shared-ts/local-room-service';
import { createMessageNamespace } from '@pkgs/message-shared-ts/message';
import type { RoomServiceReceipt } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_ERROR_TYPE } from '@pkgs/room-root-shared-ts/types';

test('a local fixture forwards the authenticated command to the topic owner', async () => {
  const apiOrigin = 'http://127.0.0.1:8787';
  const topic = 'chess-match:alice+bob';
  const receipt: RoomServiceReceipt = { ok: true, state: {} };
  const payload = createMessageNamespace('fixture')(
    'formation',
    (input): input is object => typeof input === 'object'
  )({});
  const service = localRoomService(apiOrigin, 'test-token', async (request) => {
    const url = new URL(request.url);
    expect(url.origin + url.pathname).toBe(apiOrigin + '/__room-service');
    expect(url.searchParams.get('topic')).toBe(topic);
    expect(url.searchParams.get('module')).toBe('chess-match');
    expect(request.method).toBe('POST');
    expect(request.headers.get('x-room-service-token')).toBe('test-token');
    expect(await request.json()).toEqual({
      operation: 'send',
      commandId: 'formation',
      payload,
    });
    return Response.json(receipt);
  });
  expect(await service.send(topic, 'formation', payload)).toEqual(receipt);
});

test.each(['eraseIdentity', 'disconnect'] as const)(
  'room %s cancels its acknowledgement',
  async (operation) => {
    let canceled = false;
    const service = createRoomService({
      idFromName: () => ({}),
      get: () => ({
        fetch: async () =>
          new Response(
            new ReadableStream({
              cancel() {
                canceled = true;
              },
            })
          ),
      }),
    });
    if (operation === 'eraseIdentity')
      await service.eraseIdentity('space:fixture', 'actor-1', 'replacement');
    if (operation === 'disconnect')
      await service.disconnect('space:fixture', 'actor-1');
    expect(canceled).toBe(true);
  }
);

test('room send consumes its receipt body and preserves a domain refusal', async () => {
  const receipt: RoomServiceReceipt = {
    ok: false,
    error: { type: ROOM_ERROR_TYPE.conflict, reason: 'finished' },
  };
  const response = Response.json(receipt);
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({ fetch: async () => response }),
  });
  expect(
    await service.send(
      'space:fixture',
      'command-1',
      createMessageNamespace('fixture')(
        'command',
        (payload): payload is object => typeof payload === 'object'
      )({})
    )
  ).toEqual(receipt);
  expect(response.bodyUsed).toBe(true);
});

test('room refusal cancels its body before throwing', async () => {
  let canceled = false;
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async () =>
        new Response(
          new ReadableStream({
            cancel() {
              canceled = true;
            },
          }),
          { status: 503 }
        ),
    }),
  });
  await expect(service.read('space:fixture')).rejects.toThrow(
    'Room service refused 503'
  );
  expect(canceled).toBe(true);
});

async function operationsToSendAndDisconnect(
  answer: object
): Promise<unknown[]> {
  const operations: unknown[] = [];
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request) => {
        const input: unknown = await request.json();
        operations.push(input);
        return Response.json(answer);
      },
    }),
  });
  await service.sendAndDisconnect(
    'space:fixture',
    'command-1',
    createMessageNamespace('fixture')(
      'command',
      (payload): payload is object => typeof payload === 'object'
    )({}),
    'actor-1'
  );
  return operations;
}

test('a room told of a departure is asked once to apply it and disconnect', async () => {
  expect(
    await operationsToSendAndDisconnect({
      ok: true,
      state: {},
      disconnected: true,
    })
  ).toMatchObject([{ operation: 'send', disconnect: 'actor-1' }]);
});

test('a room still running older code is asked to disconnect on its own', async () => {
  expect(
    await operationsToSendAndDisconnect({ ok: true, state: {} })
  ).toMatchObject([
    { operation: 'send', disconnect: 'actor-1' },
    { operation: 'disconnect', identity: 'actor-1' },
  ]);
});

test('room authority queries send the authority operation and parse boolean responses', async () => {
  const answers: unknown[] = [{ authority: true }, { authority: false }, null];
  const operations: unknown[] = [];
  const service = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request) => {
        operations.push(await request.json());
        return Response.json(answers.shift() ?? null);
      },
    }),
  });
  expect(await service.hasAuthority('space:fixture')).toBe(true);
  expect(await service.hasAuthority('space:fixture')).toBe(false);
  expect(await service.hasAuthority('space:fixture')).toBe(false);
  expect(operations).toEqual([
    { operation: 'authority' },
    { operation: 'authority' },
    { operation: 'authority' },
  ]);
});

function createIndexFixture() {
  const online = new Set<string>();
  let queries = 0;
  const index: RoomAuthorityIndex = {
    queryOnline: async (topics) => {
      queries += 1;
      return topics.filter((topic) => online.has(topic));
    },
    markOffline: async (topic) => {
      online.delete(topic);
    },
  };
  return { index, online, queryCount: () => queries };
}

test('onlineAuthorities avoids per-room DO fan-out when the authority index reports offline spaces and self-heals stale entries', async () => {
  const { index, online, queryCount } = createIndexFixture();
  const roomProbes: string[] = [];
  const liveRooms = new Set(['space:live-1']);
  const service = createRoomService(
    {
      idFromName: (topic: string) => ({ topic }),
      get: () => ({
        fetch: async (request: Request) => {
          const topic = new URL(request.url).searchParams.get('topic') ?? '';
          roomProbes.push(topic);
          return Response.json({ authority: liveRooms.has(topic) });
        },
      }),
    },
    { authorityIndex: index }
  );

  const fortyTopics = Array.from(
    { length: 40 },
    (_, offset) => `space:s-${String(offset)}`
  );
  expect(await service.onlineAuthorities?.(fortyTopics, { limit: 6 })).toEqual(
    new Set()
  );
  expect(queryCount()).toBe(1);
  expect(roomProbes).toEqual([]);

  online.add('space:live-1');
  online.add('space:stale-crash');

  const confirmed = await service.onlineAuthorities?.([
    'space:stale-crash',
    'space:live-1',
    ...fortyTopics,
  ]);
  expect(confirmed).toEqual(new Set(['space:live-1']));
  expect(roomProbes).toEqual(['space:stale-crash', 'space:live-1']);

  roomProbes.length = 0;
  const second = await service.onlineAuthorities?.([
    'space:stale-crash',
    'space:live-1',
  ]);
  expect(second).toEqual(new Set(['space:live-1']));
  expect(roomProbes).toEqual(['space:live-1']);
});

test('onlineAuthorities bounds concurrency and stops early on limit when index is unavailable', async () => {
  let inFlight = 0;
  let peakInFlight = 0;
  const probed: string[] = [];
  const service = createRoomService(
    {
      idFromName: (topic: string) => ({ topic }),
      get: () => ({
        fetch: async (request: Request) => {
          inFlight += 1;
          peakInFlight = Math.max(peakInFlight, inFlight);
          await Promise.resolve();
          const topic = new URL(request.url).searchParams.get('topic') ?? '';
          probed.push(topic);
          inFlight -= 1;
          return Response.json({ authority: true });
        },
      }),
    },
    {
      authorityIndex: {
        queryOnline: async () => null,
        markOffline: async () => undefined,
      },
    }
  );
  const topics = Array.from(
    { length: 20 },
    (_, index) => `space:t-${String(index)}`
  );
  const limited = await service.onlineAuthorities?.(topics, { limit: 4 });
  expect(limited).toEqual(new Set(topics.slice(0, 4)));
  expect(probed).toHaveLength(4);
  expect(peakInFlight).toBeLessThanOrEqual(6);

  probed.length = 0;
  peakInFlight = 0;
  const all = await service.onlineAuthorities?.(topics);
  expect(all?.size).toBe(20);
  expect(peakInFlight).toBeLessThanOrEqual(6);
});
