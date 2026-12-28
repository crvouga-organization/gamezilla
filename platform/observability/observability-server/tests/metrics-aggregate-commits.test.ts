import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PageHighWaters } from '@platform/observability-server/metrics-aggregate-fold';
import {
  AGGREGATE_COMMIT_SPACING_MS,
  createAggregateCommits,
} from '@platform/observability-server/metrics-aggregate-pages';

function world() {
  const time = createHarnessClock();
  const puts: Record<string, unknown>[] = [];
  const highWater: PageHighWaters = new Map();
  let failing = false;
  const commit = createAggregateCommits({
    storage: {
      get: async () => undefined,
      list: async () => new Map(),
      delete: async () => undefined,
      put: async (entries) => {
        if (failing) throw new Error('storage is full');
        puts.push(entries);
      },
    },
    clock: time.clock,
    timers: time.timers,
    highWater,
    stateEntries: () => ({ state: puts.length }),
  });
  return {
    commit,
    puts,
    highWater,
    time,
    fail: () => {
      failing = true;
    },
  };
}

test('senders within one second share one save and each waits for it', async () => {
  const w = world();
  await w.commit([]);
  const waiting = Array.from({ length: 500 }, () => w.commit([]));
  expect(w.puts).toHaveLength(1);
  w.time.clock.advance(AGGREGATE_COMMIT_SPACING_MS);
  await Promise.all(waiting);
  expect(w.puts).toHaveLength(2);
});

test('one save never exceeds the storage limit of 128 entries and forgets no page', async () => {
  const w = world();
  const pages = Array.from({ length: 300 }, (_, index) => `page-${index}`);
  for (const page of pages) w.highWater.set(page, {});
  await w.commit(pages);
  expect(w.puts.every((put) => Object.keys(put).length <= 128)).toBe(true);
  expect(w.puts.flatMap((put) => Object.keys(put))).toHaveLength(601);
});

test('a failed save is reported to its senders', async () => {
  const w = world();
  w.fail();
  await expect(w.commit([])).rejects.toThrow('storage is full');
});
