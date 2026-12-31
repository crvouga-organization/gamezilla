import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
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
