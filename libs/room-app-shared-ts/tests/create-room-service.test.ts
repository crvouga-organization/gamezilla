import { expect, test } from 'bun:test';
import {
  parseAuthorityIndexQueryResponse,
  parseAuthorityIndexRequest,
  ROOM_AUTHORITY_INDEX_PATH,
  ROOM_AUTHORITY_INDEX_TOPIC,
} from '@libs/room-app-shared-ts/authority-index';
import {
  createRoomService,
  notifyRoomAuthority,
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

function namedNamespace(
  handle: (target: string, request: Request) => Promise<Response>
) {
  const names = new WeakMap<object, string>();
  return {
    idFromName(name: string): object {
      const token = {};
      names.set(token, name);
      return token;
    },
    get(id: object) {
      const target = names.get(id) ?? '';
      return { fetch: (request: Request) => handle(target, request) };
    },
  };
}

function bodyOperation(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('operation' in body)) {
    return undefined;
  }
  const op = Reflect.get(body, 'operation');
  return typeof op === 'string' ? op : undefined;
}

test('hasAuthorities queries the authority index once and verifies only active rooms', async () => {
  const indexCalls: unknown[] = [];
  const probedRooms: string[] = [];
  const onlineRooms = new Set(['space:s-3', 'space:s-27']);
  const service = createRoomService(
    namedNamespace(async (target, request) => {
      const url = new URL(request.url);
      const body: unknown = await request.json();
      if (
        target === ROOM_AUTHORITY_INDEX_TOPIC &&
        url.pathname === ROOM_AUTHORITY_INDEX_PATH
      ) {
        indexCalls.push(body);
        return Response.json({
          initialized: true,
          active: ['space:s-3', 'space:s-27', 'space:s-stale'],
        });
      }
      probedRooms.push(target);
      return Response.json({ authority: onlineRooms.has(target) });
    })
  );
  const topics = Array.from({ length: 40 }, (_, i) => `space:s-${i}`);
  topics.push('space:s-stale');

  const online = await service.hasAuthorities?.(topics);
  expect([...(online ?? [])].sort()).toEqual(['space:s-27', 'space:s-3']);
  expect(probedRooms.sort()).toEqual([
    'space:s-27',
    'space:s-3',
    'space:s-stale',
  ]);
  expect(indexCalls).toEqual([
    { operation: 'query', topics },
    { operation: 'set', topic: 'space:s-stale', online: false },
  ]);
});

test('hasAuthorities returns immediately with zero room probes when the index reports no active topics', async () => {
  let roomProbes = 0;
  const service = createRoomService(
    namedNamespace(async (target, request) => {
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        await request.body?.cancel();
        return Response.json({ initialized: true, active: [] });
      }
      roomProbes += 1;
      return Response.json({ authority: false });
    })
  );
  const topics = Array.from({ length: 40 }, (_, i) => `space:offline-${i}`);
  const online = await service.hasAuthorities?.(topics);
  expect([...(online ?? [])]).toEqual([]);
  expect(roomProbes).toBe(0);
});

test('hasAuthorities seeds an uninitialized index and falls back when the index route is unavailable', async () => {
  const seeded: unknown[] = [];
  const uninitialized = createRoomService(
    namedNamespace(async (target, request) => {
      const body: unknown = await request.json();
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        if (bodyOperation(body) === 'query') {
          return Response.json({ initialized: false, active: [] });
        }
        seeded.push(body);
        return new Response(null, { status: 204 });
      }
      return Response.json({ authority: target === 'space:live' });
    })
  );
  const seededOnline = await uninitialized.hasAuthorities?.([
    'space:live',
    'space:dead',
  ]);
  expect([...(seededOnline ?? [])]).toEqual(['space:live']);
  expect(seeded).toEqual([{ operation: 'seed', active: ['space:live'] }]);

  const fallback = createRoomService(
    namedNamespace(async (target, request) => {
      await request.body?.cancel();
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        return new Response(null, { status: 404 });
      }
      return Response.json({ authority: target === 'space:live' });
    })
  );
  const fallbackOnline = await fallback.hasAuthorities?.([
    'space:live',
    'space:dead',
  ]);
  expect([...(fallbackOnline ?? [])]).toEqual(['space:live']);
});

test('authority index request and response parsers validate every operation and reject malformed payloads', () => {
  expect(parseAuthorityIndexRequest(null)).toBeNull();
  expect(parseAuthorityIndexRequest([])).toBeNull();
  expect(parseAuthorityIndexRequest({ operation: 'unknown' })).toBeNull();
  expect(
    parseAuthorityIndexRequest({ operation: 'query', topics: ['space:a'] })
  ).toEqual({ operation: 'query', topics: ['space:a'] });
  expect(
    parseAuthorityIndexRequest({ operation: 'query', topics: [123] })
  ).toBeNull();
  expect(
    parseAuthorityIndexRequest({
      operation: 'set',
      topic: 'space:a',
      online: true,
    })
  ).toEqual({ operation: 'set', topic: 'space:a', online: true });
  expect(
    parseAuthorityIndexRequest({ operation: 'set', topic: '', online: true })
  ).toBeNull();
  expect(
    parseAuthorityIndexRequest({
      operation: 'set',
      topic: 'space:a',
      online: 'yes',
    })
  ).toBeNull();
  expect(
    parseAuthorityIndexRequest({ operation: 'seed', active: ['space:a'] })
  ).toEqual({ operation: 'seed', active: ['space:a'] });
  expect(
    parseAuthorityIndexRequest({ operation: 'seed', active: 'space:a' })
  ).toBeNull();

  expect(parseAuthorityIndexQueryResponse(null)).toBeNull();
  expect(
    parseAuthorityIndexQueryResponse({ initialized: 'yes', active: [] })
  ).toBeNull();
  expect(
    parseAuthorityIndexQueryResponse({ initialized: true, active: [1] })
  ).toBeNull();
  expect(
    parseAuthorityIndexQueryResponse({
      initialized: true,
      active: ['space:a'],
    })
  ).toEqual({ initialized: true, active: ['space:a'] });
});

test('notifyRoomAuthority handles empty inputs, missing bindings, and transport failures', async () => {
  expect(await notifyRoomAuthority(undefined, 'space:a', true)).toBe(false);
  expect(
    await notifyRoomAuthority(
      namedNamespace(async () => new Response(null, { status: 204 })),
      '',
      true
    )
  ).toBe(false);
  expect(
    await notifyRoomAuthority(
      namedNamespace(async () => new Response(null, { status: 204 })),
      ROOM_AUTHORITY_INDEX_TOPIC,
      true
    )
  ).toBe(false);
  expect(
    await notifyRoomAuthority(
      namedNamespace(async () => new Response(null, { status: 204 })),
      'space:a',
      true
    )
  ).toBe(true);
  expect(
    await notifyRoomAuthority(
      namedNamespace(async () => {
        throw new Error('index offline');
      }),
      'space:a',
      false
    )
  ).toBe(false);
});

test('hasAuthorities handles empty inputs, missing bindings, malformed index JSON, and index transport failures', async () => {
  const missingService = createRoomService(undefined);
  expect([...((await missingService.hasAuthorities?.([''])) ?? [])]).toEqual(
    []
  );
  await expect(missingService.hasAuthorities?.(['space:a'])).rejects.toThrow(
    'Room service binding is missing'
  );

  const malformedJson = createRoomService(
    namedNamespace(async (target) => {
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        return new Response('not-json', { status: 200 });
      }
      return Response.json({ authority: target === 'space:live' });
    })
  );
  expect([
    ...((await malformedJson.hasAuthorities?.(['space:live'])) ?? []),
  ]).toEqual(['space:live']);

  const throwingIndex = createRoomService(
    namedNamespace(async (target) => {
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        throw new Error('network error');
      }
      return Response.json({ authority: target === 'space:live' });
    })
  );
  expect([
    ...((await throwingIndex.hasAuthorities?.(['space:live'])) ?? []),
  ]).toEqual(['space:live']);

  const failingSeed = createRoomService(
    namedNamespace(async (target, request) => {
      const body: unknown = await request.json();
      if (target === ROOM_AUTHORITY_INDEX_TOPIC) {
        if (bodyOperation(body) === 'query') {
          return Response.json({ initialized: false, active: [] });
        }
        throw new Error('seed failed');
      }
      return Response.json({ authority: target === 'space:live' });
    })
  );
  expect([
    ...((await failingSeed.hasAuthorities?.(['space:live'])) ?? []),
  ]).toEqual(['space:live']);
});
