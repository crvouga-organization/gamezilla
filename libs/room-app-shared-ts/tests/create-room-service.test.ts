import { expect, test } from 'bun:test';
import { withCachedRoomAuthority } from '@libs/room-app-shared-ts/cached-room-authority';
import { createRoomService } from '@libs/room-app-shared-ts/create-room-service';
import { localRoomService } from '@libs/room-app-shared-ts/local-room-service';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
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

test('bounded room authority checks abort slow probes, return false, and cancel late unread bodies', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  let aborted = false;
  let canceled = false;
  const lateResponse = Promise.withResolvers<Response>();
  const service = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({
        fetch: (request) => {
          request.signal.addEventListener('abort', () => {
            aborted = true;
          });
          return lateResponse.promise;
        },
      }),
    },
    { authorityTimeoutMs: 200, timers }
  );

  const pending = service.hasAuthority('space:slow');
  clock.advance(200);
  expect(await pending).toBe(false);
  expect(aborted).toBe(true);
  expect(clock.pendingOneShotCount()).toBe(0);

  lateResponse.resolve(
    new Response(
      new ReadableStream({
        cancel() {
          canceled = true;
        },
      })
    )
  );
  await Promise.resolve();
  await Promise.resolve();
  expect(canceled).toBe(true);

  const fastService = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () => Response.json({ authority: true }),
      }),
    },
    { authorityTimeoutMs: 200, timers }
  );
  expect(await fastService.hasAuthority('space:fast')).toBe(true);
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('cached room authority deduplicates in-flight probes, caches within TTL, and invalidates on disconnect', async () => {
  const { clock } = createHarnessClock({ startMs: 1_000 });
  const deferred = Promise.withResolvers<boolean>();
  let calls = 0;
  let nextAnswer = true;
  const base = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async () => Response.json({ ok: true, state: {} }),
    }),
  });
  const cached = withCachedRoomAuthority(
    {
      ...base,
      hasAuthority: async () => {
        calls += 1;
        if (calls === 1) return deferred.promise;
        return nextAnswer;
      },
      disconnect: async () => {},
    },
    { now: clock.now, ttlMs: 2_500, maxEntries: 2 }
  );

  const first = cached.hasAuthority('space:a');
  const second = cached.hasAuthority('space:a');
  expect(calls).toBe(1);
  deferred.resolve(true);
  expect(await Promise.all([first, second])).toEqual([true, true]);

  clock.advance(2_000);
  expect(await cached.hasAuthority('space:a')).toBe(true);
  expect(calls).toBe(1);

  clock.advance(500);
  nextAnswer = false;
  expect(await cached.hasAuthority('space:a')).toBe(false);
  expect(calls).toBe(2);

  nextAnswer = true;
  await cached.disconnect('space:a', 'host');
  expect(await cached.hasAuthority('space:a')).toBe(true);
  expect(calls).toBe(3);

  await cached.hasAuthority('space:b');
  await cached.hasAuthority('space:c');
  expect(calls).toBe(5);
  await cached.hasAuthority('space:a');
  expect(calls).toBe(6);
});
