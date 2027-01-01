import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
  networkStateWifi,
} from '@platform/device-shared/network-state';
import { HttpAbortError } from '@platform/http-client-shared/http-abort-error';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createAppLocalSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import type { SyncApiFetch } from '@product/app-env-client/sync-api';
import { composeSubs } from '@product/app-module-shared/compose';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { createHarnessNet } from '@product/test-world-harness/net';

const PATH = '/api/mutations';

async function settle() {
  for (let turn = 0; turn < 500; turn++) await Promise.resolve();
}

function heldUploads(now: () => number) {
  const net = createHarnessNet();
  const held = net.holdHttp('alice', PATH);
  const delivered: string[] = [];
  const requests: { body: string; answer: Promise<Response> }[] = [];
  const send = net.wrapHop('alice', 'server', async (_input, init) => {
    delivered.push(String(init?.body));
    return Response.json({
      ok: true,
      serverTimeMs: now(),
      ackSeq: 2,
      verdicts: ['a', 'b'].map((mutationId) => ({
        mutationId,
        status: 'applied',
      })),
    });
  });
  const fetchFn: SyncApiFetch = (input, init) => {
    if (!String(input).endsWith(PATH))
      return Promise.resolve(Response.json({ responses: [] }));
    if (new Headers(init?.headers).get('Authorization') === 'Bearer expired')
      return Promise.resolve(
        Response.json({ reason: 'expired' }, { status: 401 })
      );
    const answer = send(input, init);
    requests.push({ body: String(init?.body), answer });
    return answer;
  };
  return { net, held, fetchFn, requests, delivered };
}

async function openDevice(initialToken: string) {
  const network = createInMemoryNetworkStatePort();
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const uploads = heldUploads(clock.now);
  let token = initialToken;
  let ids = 0;
  const engine = await createAppLocalSyncEngine({
    loadApp: async () => composeSubs([]),
    config: { getApiUrl: () => 'https://api.test' },
    fetchFn: uploads.fetchFn,
    userId: 'alice',
    databaseName: 'harness_alice',
    auth: {
      getAccountId: () => 'alice',
      getDeviceId: () => 'phone',
      getSessionToken: () => token,
    },
    getFreshAuthToken: async () => {
      token = 'renewed';
      return token;
    },
    clock,
    timers,
    createId: () => `id-${++ids}`,
    random: () => 0.5,
    network,
    moderation: shippedModerationRules(),
    mutationRegistry: {},
    openSqlClient: async () => {
      const db = SqlClientImplEmulatesSqlite.open();
      await db.connect();
      return db;
    },
    createPubSub: () => null,
  });
  return { engine, network, clock, ...uploads };
}

test.each(['valid', 'expired'])(
  'disconnect aborts a held POST (initial token %s) and reconnect sends the durable batch once',
  async (token) => {
    const { engine, network, clock, net, held, requests, delivered } =
      await openDevice(token);
    try {
      await engine.connect();
      const at = new Date(clock.now()).toISOString();
      await engine.db.run(sql`
        INSERT INTO sync_engine_mutations (id, name, args, client_id, seq, created_at, updated_at)
        VALUES ('a', 'note', '{}', 'phone', 1, ${at}, ${at}),
               ('b', 'note', '{}', 'phone', 2, ${at}, ${at})
      `);
      engine.wakeUploads();
      await settle();
      expect(held.requestsStarted()).toBe(1);
      const original = present(requests[0], 'the held POST');

      network.emit(networkStateNone());
      clock.advance(60_000);
      await settle();
      expect(held.requestsStarted()).toBe(1);
      expect(await engine.pendingMutationCount()).toBe(2);

      network.emit(networkStateWifi());
      await settle();
      expect(held.requestsStarted()).toBe(2);
      net.releaseHttp('alice', PATH);
      await settle();
      expect(delivered).toEqual([original.body]);
      await expect(original.answer).rejects.toBeInstanceOf(HttpAbortError);
      expect(requests[1]?.body).toBe(original.body);
      expect(await engine.pendingMutationCount()).toBe(0);
      expect(await engine.mutationOutcome('a')).toBe('confirmed');
      expect(await engine.mutationOutcome('b')).toBe('confirmed');
    } finally {
      await engine.disconnect();
      net.dispose();
      await engine.db.disconnect();
    }
  }
);
