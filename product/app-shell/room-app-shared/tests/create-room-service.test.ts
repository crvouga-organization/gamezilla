import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createMessageNamespace } from '@platform/message-shared/message';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { withCachedRoomAuthority } from '@product/room-app-shared/cached-room-authority';
import {
  createRoomService,
  type RoomAuthorityIndex,
} from '@product/room-app-shared/create-room-service';
import { localRoomService } from '@product/room-app-shared/local-room-service';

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

  const lateReject = Promise.withResolvers<Response>();
  const lateRejectService = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({ fetch: () => lateReject.promise }),
    },
    { authorityTimeoutMs: 200, timers }
  );
  const lateRejectPending = lateRejectService.hasAuthority('space:late-err');
  clock.advance(200);
  expect(await lateRejectPending).toBe(false);
  lateReject.reject(new Error('aborted'));
  await Promise.resolve();
});

test('bounded room authority checks resolve fast answers and propagate errors cleanly', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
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

  let refusedCanceled = false;
  const refusedService = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () =>
          new Response(
            new ReadableStream({
              cancel() {
                refusedCanceled = true;
              },
            }),
            { status: 503 }
          ),
      }),
    },
    { authorityTimeoutMs: 200, timers }
  );
  await expect(refusedService.hasAuthority('space:refused')).rejects.toThrow(
    'Room service refused 503'
  );
  expect(refusedCanceled).toBe(true);

  const failingService = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () => {
          throw new Error('network down');
        },
      }),
    },
    { authorityTimeoutMs: 200, timers }
  );
  await expect(failingService.hasAuthority('space:down')).rejects.toThrow(
    'network down'
  );
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('cached room authority deduplicates in-flight probes, caches within TTL, and invalidates on disconnect', async () => {
  const { clock } = createHarnessClock({ startMs: 1_000 });
  const deferred = Promise.withResolvers<boolean>();
  let calls = 0;
  let nextAnswer: boolean | Error = true;
  const base = createRoomService({
    idFromName: () => ({}),
    get: () => ({
      fetch: async () =>
        Response.json({ ok: true, state: {}, disconnected: true }),
    }),
  });
  const cached = withCachedRoomAuthority(
    {
      ...base,
      hasAuthority: async () => {
        calls += 1;
        if (calls === 1) return deferred.promise;
        if (nextAnswer instanceof Error) throw nextAnswer;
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
  await cached.setAvailability('space:a', false);
  expect(await cached.hasAuthority('space:a')).toBe(true);
  const payload = createMessageNamespace('fixture')(
    'command',
    (value): value is object => typeof value === 'object'
  )({});
  await cached.sendAndDisconnect('space:a', 'cmd-1', payload, 'host');
  expect(await cached.hasAuthority('space:a')).toBe(true);
  expect(calls).toBe(5);
});

test('cached room authority evicts oldest entries, retries after errors, and supports zero TTL', async () => {
  const { clock } = createHarnessClock({ startMs: 1_000 });
  let calls = 0;
  let shouldFail = false;
  const base = createRoomService({
    idFromName: () => ({}),
    get: () => ({ fetch: async () => Response.json({ ok: true, state: {} }) }),
  });
  const cached = withCachedRoomAuthority(
    {
      ...base,
      hasAuthority: async () => {
        calls += 1;
        if (shouldFail) throw new Error('transient');
        return true;
      },
    },
    { now: clock.now, ttlMs: 2_500, maxEntries: 2 }
  );
  await cached.hasAuthority('space:a');
  await cached.hasAuthority('space:b');
  await cached.hasAuthority('space:c');
  await cached.hasAuthority('space:a');
  expect(calls).toBe(4);

  shouldFail = true;
  await expect(cached.hasAuthority('space:err')).rejects.toThrow('transient');
  shouldFail = false;
  expect(await cached.hasAuthority('space:err')).toBe(true);

  const zeroTtl = withCachedRoomAuthority(
    {
      ...base,
      hasAuthority: async () => {
        calls += 1;
        return true;
      },
    },
    { now: clock.now, ttlMs: 0 }
  );
  await zeroTtl.hasAuthority('space:z');
  await zeroTtl.hasAuthority('space:z');
  expect(calls).toBe(8);
});

test('createRoomService wraps cached authority probes so observers only run on cache misses', async () => {
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  let observed = 0;
  let fetches = 0;
  const observedService = createRoomService(
    {
      idFromName: () => ({}),
      get: () => ({
        fetch: async () => {
          fetches += 1;
          return Response.json({ authority: true });
        },
      }),
    },
    {
      authorityTimeoutMs: 200,
      authorityCacheTtlMs: 2_500,
      now: clock.now,
      timers,
      observeAuthority: async (work) => {
        observed += 1;
        return work();
      },
    }
  );
  expect(await observedService.hasAuthority('space:traced')).toBe(true);
  expect(await observedService.hasAuthority('space:traced')).toBe(true);
  expect(observed).toBe(1);
  expect(fetches).toBe(1);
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

test('createRoomService pins Durable Object placement to enam', async () => {
  const getOptions: ({ readonly locationHint?: string } | undefined)[] = [];
  const service = createRoomService({
    idFromName: (topic: string) => ({ topic }),
    get: (_id: object, options?: { readonly locationHint?: string }) => {
      getOptions.push(options);
      return { fetch: async () => Response.json({ authority: false }) };
    },
  });
  expect(await service.hasAuthority('chess-match:new-game')).toBe(false);
  expect(getOptions).toEqual([{ locationHint: 'enam' }]);
});
