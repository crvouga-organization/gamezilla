import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { emptyObjectSchema } from '@platform/sync-engine-shared/standard-schema';
import { emptySql, mergeDepsDouble } from './engine-doubles';

const record = defineQuery({
  name: 'record',
  params: emptyObjectSchema,
  result: emptyObjectSchema,
});

async function pass(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

// regression: result-fetched-ahead-stays-missing-after-a-failed-start
test('a result whose early request failed is asked for as soon as a screen shows it', async () => {
  const db = emptySql();
  const asked: string[] = [];
  const errors: unknown[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'host',
    db,
    postQueries: (batch) => {
      asked.push(batch.map(({ name }) => name).join());
      return Promise.reject(
        new HttpNetworkError('query', new Error('the server stopped'))
      );
    },
    getMergeDeps: () => mergeDepsDouble(db),
    queryRegistry: queryRegistry([record]),
    onError: (error) => errors.push(error),
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  const ahead = runtime.subscribe({
    name: 'record',
    params: {},
    settleOnNetworkError: true,
  });
  runtime.start();
  await pass(200);
  expect(asked).toEqual(['record']);
  expect(errors).toHaveLength(1);

  const shown = runtime.subscribe({ name: 'record', params: {} });
  await pass(200);
  expect(asked).toEqual(['record', 'record']);
  shown.unsubscribe();
  ahead.unsubscribe();
  await runtime.stopAndDrain();
});
