import { beforeAll, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { QUERY_RECONCILE_INTERVAL_MS } from '@platform/sync-engine-client/subscription-runtime';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { warmEngine } from '@platform/sync-engine-harness/warm-engine';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';

beforeAll(warmEngine);

const DAY_MS = 86_400_000;

async function expectOfflineRefresh(
  refreshQueries: () => Promise<void>,
  advance: (ms: number) => void
) {
  let settled = false;
  const refresh = refreshQueries().then(() => {
    settled = true;
  });
  for (let day = 0; day < 30; day += 1) {
    advance(DAY_MS);
    await Promise.resolve();
  }
  expect(settled).toBe(true);
  await refresh;
}

test('an app the platform reports offline sends no queries for a month, then resumes on reconnect', async () => {
  // regression: sync-reconcile-tick-polls-while-offline
  const db = SqlClientImplBunSqlite.openMemory();
  const time = createHarnessClock();
  const control = createControllableLifecycle({ online: true });
  let queriesSent = 0;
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
    postQueries: async (requests) => {
      queriesSent += 1;
      return requests.map(() => ({ status: 'not_modified' as const }));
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
    lifecycle: control.lifecycle,
    reconcileIntervalMs: QUERY_RECONCILE_INTERVAL_MS,
    enableMutationUpload: false,
  });
  try {
    await engine.connect();
    await engine.refreshQueries();
    control.setOnline(false);
    const sentBeforeLeaving = queriesSent;
    await expectOfflineRefresh(engine.refreshQueries, time.clock.advance);
    expect(queriesSent).toBe(sentBeforeLeaving);
    control.setOnline(true);
    await engine.refreshQueries();
    expect(queriesSent).toBeGreaterThan(sentBeforeLeaving);
  } finally {
    await engine.disconnect();
    await db.disconnect();
  }
});

test('a scheduled query retry waits for the platform to come back online', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  const time = createHarnessClock();
  const control = createControllableLifecycle({ foreground: false });
  const retryAfterMs = 1_000;
  let queriesSent = 0;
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
    postQueries: async () => {
      queriesSent += 1;
      if (queriesSent === 1) {
        return [{ status: 'retry_later', code: 'busy', retryAfterMs }];
      }
      return [{ status: 'not_modified' }];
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
    lifecycle: control.lifecycle,
    reconcileIntervalMs: 0,
    enableMutationUpload: false,
  });
  try {
    await engine.connect();
    control.setForeground(true);
    await engine.refreshQueries();
    expect(queriesSent).toBe(1);
    expect(time.clock.nextDueAt()).toBe(time.clock.now() + retryAfterMs);

    control.setOnline(false);
    time.clock.advance(retryAfterMs);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(queriesSent).toBe(1);

    control.setOnline(true);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(queriesSent).toBe(2);
  } finally {
    await engine.disconnect();
    await db.disconnect();
  }
});
