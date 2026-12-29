import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import sql from '@platform/sql-shared/sql';
import {
  MutationUploadQueue,
  type MutationUploadRow,
} from '@platform/sync-engine-client/mutation-upload-queue';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { applied, queueWith } from './mutation-upload-fixture';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
}

async function newOwner(changes: readonly string[]) {
  const db = await queueWith(changes);
  let reads = 0;
  const counted: typeof db = Object.assign(Object.create(db), {
    query: (query: Parameters<typeof db.query>[0]) => {
      reads += 1;
      return db.query(query);
    },
  });
  const { clock, timers } = createHarnessClock({ startMs: 10_000 });
  const demand = createServerDemand();
  const reasons: string[] = [];
  demand.onNeeded((reason) => reasons.push(reason));
  const bus = createTableChangeBus();
  const sent: string[] = [];
  const queue = new MutationUploadQueue({
    db: counted,
    bus,
    clientId: () => 'client-1',
    postBatch: async (rows: readonly MutationUploadRow[]) => {
      sent.push(...rows.map((row) => row.id));
      return applied(rows);
    },
    onError: (error) => {
      throw error;
    },
    timers,
    now: clock.now,
    serverDemand: demand,
    staysWithOwner: async (name) => name === 'note',
  });
  bus.subscribe((tables) => {
    if (tables.has('sync_engine_mutations')) queue.wake();
  });
  const pass = async (ms: number) => {
    for (let waited = 0; waited < ms; waited += 100) {
      clock.advance(100);
      await settle();
    }
  };
  const writes = async (seq: number, name: string) => {
    const at = new Date(clock.now()).toISOString();
    await db.run(sql`
      INSERT INTO sync_engine_mutations (
        id, name, args, client_id, seq, created_at, updated_at, deleted_at
      ) VALUES (
        ${`m-${seq}`}, ${name}, ${'{}'}, ${'client-1'}, ${seq}, ${at}, ${at},
        ${null}
      )
    `);
    bus.emit(['sync_engine_mutations']);
    await settle();
  };
  return { demand, pass, queue, reads: () => reads, reasons, sent, writes };
}

test('changes that concern only their owner stay on the device', async () => {
  const app = await newOwner(['{"n":1}', '{"n":2}', '{"n":3}']);
  app.queue.start();
  await settle();
  await app.pass(60_000);
  await app.writes(4, 'note');
  await app.pass(60_000);
  expect(app.sent).toEqual([]);
  expect(app.reasons).toEqual([]);
  expect(app.reads()).toBeLessThan(20);
  await app.queue.stop();
});

test('a change that concerns anyone else sends everything, oldest first', async () => {
  const app = await newOwner(['{"n":1}', '{"n":2}', '{"n":3}']);
  app.queue.start();
  await settle();
  await app.writes(4, 'invite');
  await app.pass(1_000);
  expect(app.reasons).toEqual(['change:invite']);
  expect(app.sent).toEqual(['m-1', 'm-2', 'm-3', 'm-4']);
  await app.queue.stop();
});

test('kept changes are sent once, as soon as the server is needed for anything', async () => {
  const app = await newOwner(['{"n":1}', '{"n":2}', '{"n":3}']);
  app.queue.start();
  await app.pass(5_000);
  app.demand.need('sign-in');
  await app.pass(1_000);
  expect(app.sent).toEqual(['m-1', 'm-2', 'm-3']);
  await app.pass(60_000);
  expect(app.sent).toEqual(['m-1', 'm-2', 'm-3']);
  await app.queue.stop();
});

test('a change left over from an earlier visit that others need is sent at once', async () => {
  const app = await newOwner([]);
  await app.writes(1, 'invite');
  app.queue.start();
  await app.pass(1_000);
  expect(app.reasons).toEqual(['change:invite']);
  expect(app.sent).toEqual(['m-1']);
  await app.queue.stop();
});
