import { expect, test } from 'bun:test';
import { WS_CLOSE_AUTH_REVOKED } from '@platform/pubsub-websocket-server/hub';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import * as z from 'zod';
import { createMuxWorld, makeMutation } from './mux-end-to-end.fixture';

const mutationReply = z.object({
  ok: z.boolean(),
  ackSeq: z.number(),
  verdicts: z.array(z.unknown()),
});

test('Mux happy path: sync.m multi-mutation batch and sync.q run over WS mux with zero HTTP', async () => {
  await using w = await createMuxWorld();
  await w.waitConnected();
  const res = mutationReply.parse(
    await w.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000001', 1, 'first'),
      makeMutation('00000000-0000-4000-8000-000000000002', 2, 'second'),
    ])
  );
  expect(res.ok).toBe(true);
  expect(res.ackSeq).toBe(2);
  expect(res.verdicts).toEqual([
    { mutationId: '00000000-0000-4000-8000-000000000001', status: 'applied' },
    { mutationId: '00000000-0000-4000-8000-000000000002', status: 'applied' },
  ]);
  const q = await w.client.postQueries([{ name: 'listNotes', params: {} }]);
  const firstQuery = q[0];
  expect(firstQuery?.status === 'ok' && 'tables' in firstQuery).toBe(true);
  if (firstQuery?.status === 'ok' && 'tables' in firstQuery) {
    const notes: unknown = Reflect.get(firstQuery.tables, 'mux_notes');
    expect(Array.isArray(notes) ? notes : []).toHaveLength(2);
  }
  expect(w.httpCalls).toEqual([]);
  expect(w.dispatchCalls.map((c) => c.path)).toEqual([
    '/api/mutations',
    '/api/query',
  ]);
});

test('Mux token rotation: auth.rebind followed by sync.m serializes cleanly without race', async () => {
  const gate2 = Promise.withResolvers<void>();
  const verifyOrder: string[] = [];
  await using w = await createMuxWorld({
    upgradeIncludesToken: false,
    initialToken: 'tok-1',
    onVerify: async (token, defaultVerify) => {
      verifyOrder.push(`start:${token}`);
      if (token === 'tok-2') await gate2.promise;
      const out = await defaultVerify();
      verifyOrder.push(`end:${token}`);
      return out;
    },
  });
  await w.waitConnected();
  const connId = w.socketRecords[0]?.connId ?? '';
  expect(w.hubTokens.has(connId)).toBe(false);
  const first = mutationReply.parse(
    await w.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000011', 1, 'no-tok'),
    ])
  );
  expect(first.ackSeq).toBe(1);
  w.pubsub.mux?.rebindAuth('tok-2');
  w.setToken('tok-3');
  const secondPromise = w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000012', 2, 'rotated'),
  ]);
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  gate2.resolve();
  expect(mutationReply.parse(await secondPromise).ackSeq).toBe(2);
  expect(w.hubTokens.get(connId)).toBe('tok-3');
  expect(w.dispatchCalls.at(-1)).toEqual({
    path: '/api/mutations',
    auth: 'Bearer tok-3',
  });
  expect(verifyOrder).toEqual([
    'start:tok-1',
    'end:tok-1',
    'start:tok-2',
    'end:tok-2',
    'start:tok-3',
    'end:tok-3',
  ]);
  expect(w.httpCalls).toEqual([]);
});

test('Mux 401 expired refreshes once without looping and rebinds for next mux call', async () => {
  let refreshes = 0;
  await using w = await createMuxWorld({
    initialToken: 'tok-1',
    refreshToken: async () => {
      refreshes += 1;
      w.setToken('tok-fresh');
      return 'tok-fresh';
    },
  });
  await w.waitConnected();
  await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000020', 1, 'warm'),
  ]);
  w.expireToken('tok-1');
  const first = mutationReply.parse(
    await w.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000021', 2, 'refreshed'),
    ])
  );
  expect(first.ackSeq).toBe(2);
  expect(refreshes).toBe(1);
  expect(w.httpCalls).toEqual([
    { path: '/api/mutations', auth: 'Bearer tok-fresh' },
  ]);
  const second = mutationReply.parse(
    await w.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000022', 3, 'rebound'),
    ])
  );
  expect(second.ackSeq).toBe(3);
  expect(refreshes).toBe(1);
  expect(w.httpCalls).toHaveLength(1);
  expect(w.dispatchCalls.at(-1)).toEqual({
    path: '/api/mutations',
    auth: 'Bearer tok-fresh',
  });
});

test('Mux 401 revoked closes 4401 and revoked auth.rebind blocks queued sync.m', async () => {
  await using w = await createMuxWorld({ initialToken: 'tok-revoked' });
  await w.waitConnected();
  await expect(
    w.client.postQueries([{ name: 'listNotes', params: {} }])
  ).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(w.revokedEvents).toEqual([{ reason: 'session_revoked', epoch: 0 }]);
  expect(w.socketRecords[0]?.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
  expect(w.httpCalls).toEqual([]);

  await using w2 = await createMuxWorld({ initialToken: 'tok-1' });
  await w2.waitConnected();
  w2.pubsub.mux?.rebindAuth('tok-revoked');
  await expect(
    w2.client.postMutations([
      makeMutation('00000000-0000-4000-8000-000000000031', 1, 'blocked'),
    ])
  ).rejects.toBeInstanceOf(SyncApiAuthError);
  await w2.flushHub();
  expect(w2.dispatchCalls).toEqual([]);
  expect(await w2.countNotes()).toBe(0);
});

test('Mux sync.http busy/too_large and mid-flight disconnect fall back with zero double-apply', async () => {
  let busyOnce = true;
  let verified = 0;
  await using w = await createMuxWorld({
    onVerify: async (_token, check) => {
      verified += 1;
      return check();
    },
    onDispatch: async (request) => {
      if (busyOnce && new URL(request.url).pathname === '/api/mutations') {
        busyOnce = false;
        return new Response(null, { status: 429 });
      }
      return undefined;
    },
  });
  await w.waitConnected();
  await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000041', 1, 'busy'),
  ]);
  await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000042', 2, 'x'.repeat(34_000)),
  ]);
  await w.client.postQueries([{ name: 'listNotes', params: {} }]);
  expect(verified).toBe(1);
  expect(w.httpCalls).toHaveLength(2);
  expect(await w.countNotes()).toBe(2);

  const dropGate = Promise.withResolvers<void>();
  let dropped = false;
  await using w2 = await createMuxWorld({
    onDispatch: async (request) => {
      if (!dropped && new URL(request.url).pathname === '/api/mutations') {
        dropped = true;
        await dropGate.promise;
      }
      return undefined;
    },
  });
  await w2.waitConnected();
  const s0 = w2.socketRecords[0];
  if (s0 === undefined) throw new Error('missing socket');
  const pending = w2.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000051', 1, 'midflight'),
  ]);
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  s0.closed = true;
  s0.handlers.onClose(1006);
  dropGate.resolve();
  const res = mutationReply.parse(await pending);
  expect(res.ok).toBe(true);
  await w2.flushHub();
  expect(w2.httpCalls).toEqual([
    { path: '/api/mutations', auth: 'Bearer tok-1' },
  ]);
  expect(await w2.countNotes()).toBe(1);
});

test('Mux obs.beat, obs.end, obs.tel, and obs.full shedding propagate end to end', async () => {
  await using w = await createMuxWorld();
  await w.waitConnected();
  w.pubsub.mux?.sendObs({
    op: 'obs.beat',
    place: 'spaces',
    activity: 'browsing',
    game: null,
    ts: 1_000,
  });
  await w.flushHub();
  w.setObsHeartbeatFull(true);
  w.pubsub.mux?.sendObs({
    op: 'obs.beat',
    place: 'spaces',
    activity: 'playing',
    game: 'sample-game',
    ts: 2_000,
  });
  w.pubsub.mux?.sendObs({ op: 'obs.end' });
  w.pubsub.mux?.sendObs({
    op: 'obs.tel',
    sample: { signal: 'metrics', body: { resourceMetrics: [] } },
  });
  await w.flushHub();
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  expect(w.obsFullCount()).toBe(1);
  expect(w.telemetry).toEqual([
    { signal: 'metrics', payload: { resourceMetrics: [] } },
  ]);
  expect(w.dispatchCalls.map((c) => c.path)).toEqual([
    '/api/observatory-live/heartbeat',
    '/api/observatory-live/heartbeat',
    '/api/observatory-live/end',
  ]);
  expect(w.httpCalls).toEqual([]);
});

test('losing the hub token uses HTTP once then verifies the same token again on the next upload', async () => {
  let verified = 0;
  await using w = await createMuxWorld({
    onVerify: async (_token, check) => {
      verified += 1;
      return check();
    },
  });
  await w.waitConnected();
  const upload = async (seq: number) => {
    const result = mutationReply.parse(
      await w.client.postMutations([
        makeMutation(
          `00000000-0000-4000-8000-00000000005${seq}`,
          seq,
          String(seq)
        ),
      ])
    );
    expect(result.ackSeq).toBe(seq);
  };
  await upload(1);
  expect(w.httpCalls).toHaveLength(0);
  w.hubTokens.clear();
  await upload(2);
  expect(w.httpCalls).toHaveLength(1);
  await upload(3);
  await upload(4);
  expect(w.httpCalls).toHaveLength(1);
  expect(verified).toBe(2);
  expect(await w.countNotes()).toBe(4);
});
