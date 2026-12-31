import { beforeAll, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { warmEngine } from '@platform/sync-engine-harness/warm-engine';
import { SyncApiAuthError } from '@platform/sync-engine-wire-client/sync-api-auth-error';
import { SyncHttpRateLimitError } from '@platform/sync-engine-wire-client/sync-http-rate-limit-error';
import { SyncHttpServerError } from '@platform/sync-engine-wire-client/sync-http-server-error';
import fc from 'fast-check';

beforeAll(warmEngine);

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

async function openTransientQuery(
  failures: number,
  failure: () => Error = () => new HttpNetworkError('net::ERR_FAILED'),
  fails: (request: number) => boolean = (request) => request <= failures
) {
  const db = SqlClientImplBunSqlite.openMemory();
  const time = createHarnessClock();
  let requests = 0;
  const engine = await createLocalSyncEngine({
    db,
    localSchema: exampleLocalSchema,
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: 'alice',
      deviceId: 'device',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(time.clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => 'device',
    sessionQueries: [{ name: 'notes', params: {} }],
    postQueries: async (batch) => {
      requests += 1;
      if (fails(requests)) throw failure();
      return batch.map(() => ({ status: 'not_modified' as const }));
    },
    postMutations: async () => ({
      ok: true,
      serverTimeMs: 0,
      verdicts: [],
      ackSeq: 0,
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
    enableMutationUpload: false,
  });
  const lookup = engine.subscribeQuery('notes', { title: 'bob' });
  let answered = false;
  void lookup.waitForFirstSync().then(() => {
    answered = true;
  });
  return {
    engine,
    time,
    requests: () => requests,
    answered: () => answered,
    close: async () => {
      lookup.unsubscribe();
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

async function recoversAfter(failures: number): Promise<void> {
  const fixture = await openTransientQuery(failures);
  try {
    await fixture.engine.connect();
    await settle();
    expect(fixture.engine.status.getSnapshot().online).toBe(false);
    expect(fixture.answered()).toBe(false);
    for (let failure = 0; failure < failures; failure += 1) {
      fixture.time.clock.advance(1000 * 2 ** failure);
      await settle();
    }
    expect(fixture.answered()).toBe(true);
    expect(fixture.engine.status.getSnapshot().online).toBe(true);
    const requests = fixture.requests();
    fixture.time.clock.advance(60_000);
    await settle();
    expect(fixture.requests()).toBe(requests);
  } finally {
    await fixture.close();
  }
  expect(fixture.time.clock.pendingOneShotCount()).toBe(0);
}

// regression: transient-query-leaves-link-offline
test('net::ERR_FAILED on the first link lookup recovers without another browser or push event', async () => {
  await recoversAfter(1);
});

test('transient query failures back off and stop retrying once the query answers', async () => {
  await assertProperty(
    'query recovery after transient failures',
    fc.asyncProperty(fc.integer({ min: 1, max: 4 }), recoversAfter)
  );
});

// regression: reconnect-outcome-timer-without-recorder
test('disconnect cancels recovery before its pending network retry can run', async () => {
  const fixture = await openTransientQuery(100);
  await fixture.engine.connect();
  await settle();
  expect(fixture.time.clock.pendingOneShotCount()).toBe(1);
  const requests = fixture.requests();
  await fixture.close();
  fixture.time.clock.advance(60_000);
  await settle();
  expect(fixture.requests()).toBe(requests);
  expect(fixture.time.clock.pendingOneShotCount()).toBe(0);
});

test('an unrelated query answering does not cancel recovery of an unanswered lookup', async () => {
  const fixture = await openTransientQuery(
    1,
    undefined,
    (request) => request === 1 || request === 3
  );
  try {
    await fixture.engine.connect();
    await settle();
    const unrelated = fixture.engine.subscribeQuery('notes', {
      title: 'carol',
    });
    await unrelated.waitForFirstSync();
    await settle();
    expect(fixture.requests()).toBe(3);
    expect(fixture.answered()).toBe(false);
    fixture.time.clock.advance(1000);
    await settle();
    expect(fixture.answered()).toBe(true);
    unrelated.unsubscribe();
  } finally {
    await fixture.close();
  }
});

async function isAskedAgainAfter(
  failure: () => Error,
  waitMs: number
): Promise<void> {
  const fixture = await openTransientQuery(1, failure);
  try {
    await fixture.engine.connect();
    await settle();
    fixture.time.clock.advance(waitMs - 1);
    await settle();
    expect(fixture.answered()).toBe(false);
    fixture.time.clock.advance(1);
    await settle();
    expect(fixture.answered()).toBe(true);
    const requests = fixture.requests();
    fixture.time.clock.advance(60_000);
    await settle();
    expect(fixture.requests()).toBe(requests);
  } finally {
    await fixture.close();
  }
  expect(fixture.time.clock.pendingOneShotCount()).toBe(0);
}

// regression: query-server-error-waits-for-reconcile
test('a 500 on the first lookup is retried within a second, not at the next reconciliation', async () => {
  await isAskedAgainAfter(
    () =>
      new SyncHttpServerError(
        '/api/query',
        500,
        'Worker returned HTTP 500 in a standard environment'
      ),
    1000
  );
});

test.each([
  ['a sign-in the server does not know yet', new SyncApiAuthError('expired')],
  ['a page that is not an answer', new SyntaxError('Unexpected token <')],
  ['a proxy that forbids it', new Error('/api/query failed (403)')],
])(
  'a first lookup refused because of %s is retried within a second',
  async (_why, refusal) => {
    await isAskedAgainAfter(() => refusal, 1000);
  }
);

test('a lookup refused because of too many requests is retried when the server allows it', async () => {
  await isAskedAgainAfter(() => new SyncHttpRateLimitError(5000), 5000);
  await isAskedAgainAfter(() => new SyncHttpRateLimitError(10), 1000);
});

test.each(['revoked', 'upgrade_required'] as const)(
  'a lookup refused for good (%s) is not retried',
  async (reason) => {
    const fixture = await openTransientQuery(
      Number.POSITIVE_INFINITY,
      () => new SyncApiAuthError(reason)
    );
    try {
      await fixture.engine.connect();
      await settle();
      const requests = fixture.requests();
      fixture.time.clock.advance(60_000);
      await settle();
      expect(fixture.requests()).toBe(requests);
      expect(fixture.time.clock.pendingOneShotCount()).toBe(0);
    } finally {
      await fixture.close();
    }
  }
);
