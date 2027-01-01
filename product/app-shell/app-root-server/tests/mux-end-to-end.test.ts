import { expect, test } from 'bun:test';
import { WS_CLOSE_AUTH_REVOKED } from '@platform/pubsub-websocket-server/hub';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import type { MutationBatchResponse } from '@platform/sync-engine-shared/v2';
import { createE2eWorld, makeMutation } from './mux-end-to-end.fixture';

test('E2E happy path: sync.m multi-mutation batch and sync.q run over WS mux with zero HTTP', async () => {
  await using w = await createE2eWorld();
  await w.waitConnected();
  const res = (await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000001', 1, 'first'),
    makeMutation('00000000-0000-4000-8000-000000000002', 2, 'second'),
  ])) as MutationBatchResponse;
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

test('E2E token rotation: auth.rebind followed by sync.m serializes cleanly without race', async () => {
  const gate2 = Promise.withResolvers<void>();
  const verifyOrder: string[] = [];
  await using w = await createE2eWorld({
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
  const first = (await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000011', 1, 'no-tok'),
  ])) as MutationBatchResponse;
  expect(first.ackSeq).toBe(1);
  w.pubsub.mux?.rebindAuth('tok-2');
  w.setToken('tok-3');
  const secondPromise = w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000012', 2, 'rotated'),
  ]);
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  gate2.resolve();
  expect(((await secondPromise) as MutationBatchResponse).ackSeq).toBe(2);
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

test('E2E 401 expired refreshes once without looping and rebinds for next mux call', async () => {
  let refreshes = 0;
  await using w = await createE2eWorld({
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
  const first = (await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000021', 2, 'refreshed'),
  ])) as MutationBatchResponse;
  expect(first.ackSeq).toBe(2);
  expect(refreshes).toBe(1);
  expect(w.httpCalls).toEqual([
    { path: '/api/mutations', auth: 'Bearer tok-fresh' },
  ]);
  const second = (await w.client.postMutations([
    makeMutation('00000000-0000-4000-8000-000000000022', 3, 'rebound'),
  ])) as MutationBatchResponse;
  expect(second.ackSeq).toBe(3);
  expect(refreshes).toBe(1);
  expect(w.httpCalls).toHaveLength(1);
  expect(w.dispatchCalls.at(-1)).toEqual({
    path: '/api/mutations',
    auth: 'Bearer tok-fresh',
  });
});

test('E2E 401 revoked closes 4401 and revoked auth.rebind blocks queued sync.m', async () => {
  await using w = await createE2eWorld({ initialToken: 'tok-revoked' });
  await w.waitConnected();
  await expect(
    w.client.postQueries([{ name: 'listNotes', params: {} }])
  ).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(w.revokedEvents).toEqual([{ reason: 'session_revoked', epoch: 0 }]);
  expect(w.socketRecords[0]?.closes).toEqual([
    { code: WS_CLOSE_AUTH_REVOKED, reason: 'auth revoked' },
  ]);
  expect(w.httpCalls).toEqual([]);

  await using w2 = await createE2eWorld({ initialToken: 'tok-1' });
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

test('E2E sync.http busy/too_large and mid-flight disconnect fall back with zero double-apply', async () => {
  let busyOnce = true;
  await using w = await createE2eWorld({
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
  expect(w.httpCalls).toHaveLength(2);
  expect(await w.countNotes()).toBe(2);

  const dropGate = Promise.withResolvers<void>();
  let dropped = false;
  await using w2 = await createE2eWorld({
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
  const res = (await pending) as MutationBatchResponse;
  expect(res.ok).toBe(true);
  await w2.flushHub();
  expect(w2.httpCalls).toEqual([
    { path: '/api/mutations', auth: 'Bearer tok-1' },
  ]);
  expect(await w2.countNotes()).toBe(1);
});

test('E2E obs.beat, obs.end, obs.tel, and obs.full shedding propagate end to end', async () => {
  await using w = await createE2eWorld();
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
    game: 'chess',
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
