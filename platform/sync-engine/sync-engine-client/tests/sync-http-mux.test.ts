import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type {
  PubSubMux,
  PubSubMuxSyncHttpInput,
} from '@platform/pubsub-shared/interface';
import {
  createSyncHttpClient,
  SyncApiAuthError,
} from '@platform/sync-engine-client/sync-http-client';

const OK_QUERY_RESPONSE = {
  responses: [{ status: 'ok', checkpoint: '1', hash: 'h1', tables: {} }],
};

type MuxMode = 'ok' | 'busy' | 'too_large' | 'revoked' | 'off';

function createMuxTestHarness() {
  const time = createHarnessClock({ startMs: 1_000 });
  const httpCalls: string[] = [];
  const muxCalls: PubSubMuxSyncHttpInput[] = [];
  const authStatuses: { status: number; accountId?: string }[] = [];
  let mode: MuxMode = 'ok';
  const mux: PubSubMux = {
    isEnabled: () => mode !== 'off',
    syncRequest: async () => ({ kind: 'http', reason: 'unavailable' }),
    syncHttp: async (input) => {
      muxCalls.push(input);
      if (mode === 'busy' || mode === 'too_large') return null;
      if (mode === 'revoked') {
        return new Response(JSON.stringify({ reason: 'revoked' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const results =
        input.path === input.queryPath
          ? OK_QUERY_RESPONSE
          : { ok: true, serverTimeMs: 1_000, verdicts: [], ackSeq: 1 };
      return new Response(JSON.stringify(results), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    sendObs: () => false,
    rebindAuth: () => false,
    onObsFull: () => () => undefined,
    onAuthRevoked: () => () => undefined,
  };
  const client = createSyncHttpClient({
    getBaseUrl: () => 'https://api.example.test',
    fetchFn: async (input) => {
      httpCalls.push(String(input));
      return new Response(JSON.stringify(OK_QUERY_RESPONSE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    auth: {
      getAccountId: () => 'acct-1',
      getDeviceId: () => '0b6f6a52-5f0e-4a39-9d1c-2f7f3f1f7a10',
      getSessionToken: () => 'tok-a',
    },
    getMux: () => mux,
    onAuthHttpStatus: (status, accountId) => {
      authStatuses.push({
        status,
        ...(accountId === undefined ? {} : { accountId }),
      });
    },
    timers: time.timers,
    now: time.clock.now,
  });
  return {
    client,
    httpCalls,
    muxCalls,
    authStatuses,
    setMode: (next: MuxMode) => {
      mode = next;
    },
  };
}

test('sync-http-client delegates sync.q and sync.m to mux.syncHttp, falls back to HTTP on null/off, and notifies 401 on revoked', async () => {
  const f = createMuxTestHarness();
  await f.client.postQueries([{ name: 'q1', params: {} }]);
  await f.client.postMutations([
    {
      id: 'm1',
      clientId: 'c1',
      seq: 1,
      name: 'noop',
      args: '{}',
      createdAt: '1970-01-01T00:00:01.000Z',
      originTraceparent: null,
    },
  ]);
  expect(f.muxCalls.map((call) => call.path)).toEqual([
    '/api/query',
    '/api/mutations',
  ]);
  expect(f.muxCalls.map((call) => call.bearer)).toEqual(['tok-a', 'tok-a']);
  expect(f.httpCalls).toEqual([]);

  f.setMode('busy');
  await f.client.postQueries([{ name: 'q1', params: {} }]);
  f.setMode('too_large');
  await f.client.postQueries([{ name: 'q1', params: {} }]);
  f.setMode('off');
  await f.client.postQueries([{ name: 'q1', params: {} }]);
  expect(f.httpCalls).toHaveLength(3);

  f.setMode('revoked');
  await expect(
    f.client.postQueries([{ name: 'q1', params: {} }])
  ).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(f.authStatuses).toEqual([{ status: 401, accountId: 'acct-1' }]);
});
