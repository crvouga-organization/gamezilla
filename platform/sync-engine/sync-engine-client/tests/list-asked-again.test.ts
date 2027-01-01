import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { hashResultSnapshot } from '@platform/sync-engine-shared/canonical';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { emptyObjectSchema } from '@platform/sync-engine-shared/standard-schema';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { emptySql, mergeDepsDouble } from './engine-doubles';

async function pass(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

function openScreen() {
  const db = emptySql();
  const asked: (readonly string[])[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'host',
    db,
    postQueries: (batch) => {
      asked.push(batch.map(({ name }) => name));
      return Promise.resolve(
        batch.map((): QueryResponse => ({ status: 'not_modified' }))
      );
    },
    getMergeDeps: () => mergeDepsDouble(db),
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  return { asked, runtime };
}

// regression: a-renamed-person-keeps-the-old-name-on-other-devices
test('a list that is opened on purpose is asked for again although its answer is held', async () => {
  const { asked, runtime } = openScreen();
  runtime.start();
  const held = runtime.subscribe({ name: 'people', params: {} });
  await pass(200);
  await held.waitForFirstSync();
  expect(asked).toEqual([['people']]);

  runtime.subscribe({ name: 'people', params: {} }).unsubscribe();
  await pass(200);
  expect(asked).toEqual([['people']]);

  const opened = runtime.subscribe({
    name: 'people',
    params: {},
    asksAgain: true,
  });
  await pass(200);
  expect(asked).toEqual([['people'], ['people']]);
  opened.unsubscribe();
  held.unsubscribe();
  await runtime.stopAndDrain();
});

test('a failed recheck of a saved result retries with the same cache key', async () => {
  const { clock, timers } = createHarnessClock();
  const db = SqlClientImplEmulatesSqlite.open();
  await ensureFrameworkSchema(db);
  const people = defineQuery({ name: 'people', result: emptyObjectSchema });
  const result = {
    value: {},
    sources: ['people'],
    sourceAsOf: null,
    period: null,
  };
  const hash = hashResultSnapshot(result);
  const seen: (string | undefined)[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    queryRegistry: { people },
    postQueries: async ([request]): Promise<QueryResponse[]> => {
      seen.push(request?.lastHash);
      if (seen.length === 2) throw new HttpNetworkError('reconnecting');
      return [{ status: 'ok', checkpoint: String(seen.length), hash, result }];
    },
    getMergeDeps: () => mergeDepsDouble(db),
    onError: (error) => {
      if (!(error instanceof HttpNetworkError)) throw error;
    },
    onSynced: () => undefined,
    expectsLink: () => false,
    now: clock.now,
    timers,
    reconcileIntervalMs: 0,
  });
  try {
    const spec = { name: people.name, params: {}, version: people.version };
    runtime.start();
    const first = runtime.subscribe(spec);
    await pass(300);
    await first.waitForFirstSync();
    first.unsubscribe();
    await pass(100);
    const repeat = runtime.subscribe({ ...spec, asksAgain: true });
    await pass(300);
    expect(seen).toEqual([undefined, hash]);
    clock.advance(1_000);
    await pass(300);
    expect(seen).toEqual([undefined, hash, hash]);
    repeat.unsubscribe();
  } finally {
    await runtime.stopAndDrain();
    await db.disconnect();
  }
});
