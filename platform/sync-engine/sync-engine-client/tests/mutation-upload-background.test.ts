import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MutationUploadQueue,
  type MutationUploadRow,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { createTableChangeBus } from '@platform/sync-engine-client/table-change-bus';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { applied, queueWith } from './mutation-upload-fixture';

async function openQueue(changes: readonly string[]) {
  const db = await queueWith(changes);
  const seen = { reads: 0, sent: new Array<string>() };
  const counted: typeof db = Object.assign(Object.create(db), {
    query: (query: Parameters<typeof db.query>[0]) => {
      seen.reads += 1;
      return db.query(query);
    },
  });
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const { lifecycle, setForeground } = createControllableLifecycle();
  const queue = new MutationUploadQueue({
    db: counted,
    bus: createTableChangeBus(),
    clientId: () => 'client-1',
    postBatch: async (rows: readonly MutationUploadRow[]) => {
      seen.sent.push(...rows.map((row) => row.id));
      return applied(rows);
    },
    onError: () => undefined,
    lifecycle,
    timers,
    now: clock.now,
  });
  const settle = async () => {
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
  };
  const pass = async (ms: number) => {
    for (let waited = 0; waited < ms; waited += 100) {
      clock.advance(100);
      await settle();
    }
  };
  return { queue, seen, settle, pass, setForeground };
}

test('a background page leaves the database alone, and uploads at once on return', async () => {
  const { queue, seen, settle, pass, setForeground } = await openQueue([]);
  queue.start();
  await settle();
  setForeground(false);
  seen.reads = 0;
  await pass(5_000);
  expect(seen.reads).toBe(0);

  setForeground(true);
  await settle();
  expect(seen.reads).toBe(1);
  await queue.stop();
});

// regression: idle-upload-queue-reads-ten-times-a-second
test('an open page with nothing to send looks for work only now and then', async () => {
  const { queue, seen, settle, pass } = await openQueue([]);
  queue.start();
  await settle();
  seen.reads = 0;
  await pass(60_000);
  expect(seen.reads).toBeGreaterThan(0);
  expect(seen.reads).toBeLessThanOrEqual(6);
  await queue.stop();
});

test('a change that was held back is sent as soon as it is released', async () => {
  const { queue, seen, settle } = await openQueue(['{}']);
  const release = queue.holdBack('m-1');
  queue.start();
  await settle();
  expect(seen.sent).toEqual([]);

  release?.();
  await settle();
  expect(seen.sent).toEqual(['m-1']);
  await queue.stop();
});
