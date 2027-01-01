import { expect, test } from 'bun:test';
import { takeLiveSearchIdentity } from '@product/app-root-server/live-search-request';
import { createAppMuxHandler } from '@product/app-root-server/mux-dispatch';
import { RESERVE_OPPONENT_SEARCH as reserve } from '@product/app-root-shared/live-requests';

const player = { actorId: 'person', deviceId: 'phone', accountId: 'person' };
const guest = { actorId: 'guest', deviceId: 'tablet', accountId: null };
const preparation = { phase: 'prepare', game: 'sample' };
const frame = {
  op: 'sync.m',
  id: 'one',
  batch: { [reserve]: preparation },
} as const;

function liveSearch(
  options: {
    supported?: boolean;
    enabled?: boolean;
    respond?: (request: Request) => Response;
  } = {}
) {
  const requests: Request[] = [];
  const tokens = new Map([['open', 'current']]);
  const handler = createAppMuxHandler({
    reserveOpponentSearch: options.supported ?? true,
    isEnabledFor: () => options.enabled ?? true,
    tokenFor: (id) => tokens.get(id),
    setToken: (id, value) => {
      tokens.set(id, value);
    },
    deleteToken: (id) => {
      tokens.delete(id);
    },
    dispatch: async (request) => {
      requests.push(request);
      return options.respond?.(request) ?? Response.json({ ready: true });
    },
    verifySession: async () => ({ kind: 'ok' }),
    ingestTelemetry: async () => 200,
  });
  return { handler, requests, tokens };
}

test('only the admitted request can consume the current player once', async () => {
  const f = liveSearch({
    respond: (request) =>
      Response.json({
        copy: takeLiveSearchIdentity(request.clone()) ?? null,
        player: takeLiveSearchIdentity(request),
        second: takeLiveSearchIdentity(request) ?? null,
      }),
  });
  expect(f.handler.requestNames).toEqual([reserve]);
  expect(await f.handler.syncMutate(player, frame, 'open')).toEqual({
    kind: 'ok',
    status: 200,
    results: { copy: null, player, second: null },
  });
  expect(f.requests).toHaveLength(1);
  const [request] = f.requests;
  if (!request) throw new Error('expected a dispatched reservation');
  expect(request.method).toBe('POST');
  expect(new URL(request.url).pathname).toBe('/api/mutations');
  expect(request.headers.get('Authorization')).toBe('Bearer current');
  expect(await request.json()).toEqual(preparation);
});

test('finishing, throwing or revoking a request leaves no reservation context', async () => {
  for (const respond of [
    () => Response.json({ ready: true }),
    () => {
      throw new Error('dispatch stopped');
    },
    () => Response.json({ reason: 'revoked' }, { status: 401 }),
  ]) {
    const f = liveSearch({ respond });
    const result = await f.handler.syncMutate(player, frame, 'open');
    expect(f.requests).toHaveLength(1);
    for (const request of f.requests)
      expect(takeLiveSearchIdentity(request)).toBeUndefined();
    expect(f.tokens.has('open')).toBe(result.kind !== 'revoked');
  }
});

test('a reservation frame cannot carry a batch, query or activation', async () => {
  const f = liveSearch();
  const refused = { kind: 'ok', status: 400, results: null } as const;
  for (const batch of [
    { [reserve]: { phase: 'activate' } },
    { [reserve]: [preparation] },
    { ...frame.batch, mutations: [] },
    { [reserve]: null },
  ]) {
    expect(
      await f.handler.syncMutate(player, { ...frame, batch }, 'open')
    ).toEqual(refused);
  }
  expect(
    await f.handler.syncQuery(player, { ...frame, op: 'sync.q' }, 'open')
  ).toEqual(refused);
  expect(await f.handler.syncMutate(guest, frame)).toEqual(refused);
  expect(f.requests).toEqual([]);
});

test('admission requires an enabled connection and an advertised operation', async () => {
  const legacy = liveSearch({ supported: false });
  expect(legacy.handler.requestNames).toEqual([]);
  expect(await legacy.handler.syncMutate(player, frame, 'open')).toMatchObject({
    status: 400,
  });
  expect(legacy.requests).toEqual([]);
  const paused = liveSearch({ enabled: false });
  expect(await paused.handler.syncMutate(guest, frame, 'open')).toEqual({
    kind: 'http',
    reason: 'busy',
  });
  expect(paused.requests).toEqual([]);
  const f = liveSearch();
  expect(await f.handler.syncMutate(player, frame, 'closed')).toEqual({
    kind: 'http',
    reason: 'busy',
    rebind: true,
  });
  expect(f.requests).toEqual([]);
});

test('an ordinary mutation still reaches the sync engine as its original batch', async () => {
  const f = liveSearch({
    respond: (request) =>
      Response.json({
        reserved: takeLiveSearchIdentity(request) !== undefined,
      }),
  });
  const batch = { mutations: [{ args: frame.batch }] };
  expect(
    await f.handler.syncMutate(player, { ...frame, batch }, 'open')
  ).toEqual({ kind: 'ok', status: 200, results: { reserved: false } });
  expect(f.requests).toHaveLength(1);
  expect(await f.requests[0]?.json()).toEqual(batch);
});
