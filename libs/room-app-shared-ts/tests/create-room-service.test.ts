import { expect, test } from 'bun:test';
import {
  createCachedRoomAuthority,
  createRoomService,
} from '@libs/room-app-shared-ts/create-room-service';
import { localRoomService } from '@libs/room-app-shared-ts/local-room-service';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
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

test('cached room authority coalesces concurrent probes, caches within TTL, and invalidates on room changes', async () => {
  let nowMs = 1_000;
  let probes = 0;
  let authority = false;
  let releaseFirst: (() => void) | undefined;
  const firstPending = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const base = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request) => {
        const body: unknown = await request.json();
        if (isPlainRecord(body) && body['operation'] === 'authority') {
          probes += 1;
          if (probes === 1) await firstPending;
          return Response.json({ authority });
        }
        return new Response(null, { status: 204 });
      },
    }),
  });

  const { rooms, invalidate } = createCachedRoomAuthority(base, {
    now: () => nowMs,
    falseTtlMs: 2_000,
    trueTtlMs: 1_000,
  });

  const concurrent = Promise.all([
    rooms.hasAuthority('space:s1'),
    rooms.hasAuthority('space:s1'),
  ]);
  releaseFirst?.();
  expect(await concurrent).toEqual([false, false]);
  expect(probes).toBe(1);

  nowMs += 1_000;
  expect(await rooms.hasAuthority('space:s1')).toBe(false);
  expect(probes).toBe(1);

  authority = true;
  invalidate('space:s1');
  expect(await rooms.hasAuthority('space:s1')).toBe(true);
  expect(probes).toBe(2);

  nowMs += 500;
  expect(await rooms.hasAuthority('space:s1')).toBe(true);
  expect(probes).toBe(2);

  authority = false;
  await rooms.disconnect('space:s1', 'host-1');
  expect(await rooms.hasAuthority('space:s1')).toBe(false);
  expect(probes).toBe(3);

  nowMs += 2_500;
  authority = true;
  expect(await rooms.hasAuthority('space:s1')).toBe(true);
  expect(probes).toBe(4);
});

test('cached room authority forwards all room methods, evicts oldest LRU entries, and invalidates on availability and sendAndDisconnect', async () => {
  const nowMs = 1_000;
  const seen: string[] = [];
  let authority = false;
  const payload = createMessageNamespace('fixture')(
    'cmd',
    (input): input is object => typeof input === 'object'
  )({});
  const base = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request) => {
        const body: unknown = await request.json();
        const op =
          isPlainRecord(body) && typeof body['operation'] === 'string'
            ? body['operation']
            : 'unknown';
        seen.push(op);
        if (op === 'authority') return Response.json({ authority });
        if (op === 'read') return Response.json({});
        if (op === 'send')
          return Response.json({ ok: true, state: {}, disconnected: true });
        return new Response(null, { status: 204 });
      },
    }),
  });

  const { rooms } = createCachedRoomAuthority(base, {
    now: () => nowMs,
    maxEntries: 2,
    falseTtlMs: 2_000,
    trueTtlMs: 1_000,
  });

  expect(await rooms.read('space:a')).toEqual({});
  expect(await rooms.send('space:a', 'c1', payload)).toEqual({
    ok: true,
    state: {},
  });
  await rooms.eraseIdentity('space:a', 'u1', 'anon');

  expect(await rooms.hasAuthority('space:a')).toBe(false);
  expect(await rooms.hasAuthority('space:b')).toBe(false);
  expect(await rooms.hasAuthority('space:c')).toBe(false);
  authority = true;
  expect(await rooms.hasAuthority('space:a')).toBe(true);

  authority = false;
  await rooms.setAvailability('space:a', false);
  expect(await rooms.hasAuthority('space:a')).toBe(false);

  authority = true;
  await rooms.sendAndDisconnect('space:a', 'c2', payload, 'u1');
  expect(await rooms.hasAuthority('space:a')).toBe(true);

  expect(seen).toContain('read');
  expect(seen).toContain('send');
  expect(seen).toContain('erase');
  expect(seen).toContain('availability');
});
