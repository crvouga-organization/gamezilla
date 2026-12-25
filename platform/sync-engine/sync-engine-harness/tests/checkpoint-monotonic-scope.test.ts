import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { Listener } from '@platform/sync-engine-harness/invariant-tracker';
import { noteListeners } from '@platform/sync-engine-harness/invariant-tracker';
import { checkClientFrameworkInvariants } from '@platform/sync-engine-harness/invariants';
import { NOTES_ALL_TOPIC } from '@platform/sync-engine-harness/topics';
import { formatCheckpoint } from '@platform/sync-engine-shared/commit-checkpoint';
import { pushHost } from './push-delivery-fixture';

// regression: checkpoint-monotonic-production-ids
test('transaction snapshots retain scope and topic high water marks on the same client', async () => {
  const { db, raw, engine } = await pushHost();
  try {
    const earlier = formatCheckpoint(1_700_000_000_000, 1);
    const later = formatCheckpoint(1_700_000_000_000, 2);
    const check = () => checkClientFrameworkInvariants(db);
    await db.run(
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${earlier}`
    );
    expect(await check()).toBeNull();
    await db.run(
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${later}`
    );
    expect(await check()).toBeNull();
    await db.run(
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${earlier}`
    );
    expect(await check(), 'checkpoint-monotonic-per-scope').toMatchObject({
      invariant: 'checkpoint-monotonic-per-scope',
      detail: expect.stringContaining('regressed'),
    });
    await db.run(
      sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${later}`
    );
    for (const seq of ['0', '-1', ' ', '0x10', '1e2']) {
      await db.run(
        sql`UPDATE sync_engine_push_applied SET last_push_seq = ${seq}`
      );
      expect(await check()).toMatchObject({
        invariant: 'push-seq-monotonic-per-topic',
      });
    }
    await db.run(
      sql`UPDATE sync_engine_push_applied SET last_push_seq = ${'2'}`
    );
    expect(await check()).toBeNull();
  } finally {
    await engine.disconnect();
    raw.close();
  }
});

test('a device whose storage was emptied starts anew and never goes back from there', async () => {
  const { db, raw, engine } = await pushHost();
  try {
    const check = () => checkClientFrameworkInvariants(db);
    const reach = async (position: string) => {
      await db.run(
        sql`UPDATE sync_engine_scope_meta SET last_checkpoint = ${position}`
      );
      return check();
    };
    expect(await reach('50')).toBeNull();
    expect(await reach('40')).toMatchObject({
      invariant: 'checkpoint-monotonic-per-scope',
    });

    await engine.clearLocalData({ reason: 'cache' });
    await engine.refreshQueries();

    expect(await reach('40')).toBeNull();
    expect(await reach('30')).toMatchObject({
      invariant: 'checkpoint-monotonic-per-scope',
    });
  } finally {
    await engine.disconnect();
    raw.close();
  }
});

const STEP_BACK = { invariant: 'push-seq-monotonic-per-topic' };

test('only a tab that starts or stops listening may let a device forget how far it got', async () => {
  const { db, raw, engine } = await pushHost();
  const tab = (topics: readonly string[], joined = 1): Listener => ({
    engine,
    joined,
    topics,
  });
  const other = (topics: readonly string[]): Listener => ({
    ...tab(topics),
    engine: db,
  });
  const reach = async (seq: string, listeners: readonly Listener[]) => {
    await db.run(
      sql`UPDATE sync_engine_push_applied SET last_push_seq = ${seq}`
    );
    noteListeners(db, listeners);
    return checkClientFrameworkInvariants(db);
  };
  try {
    const listening = tab([NOTES_ALL_TOPIC]);
    expect(await reach('9', [listening])).toBeNull();
    expect(await reach('8', [listening])).toMatchObject(STEP_BACK);
    expect(await reach('7', [listening, other([])])).toBeNull();
    expect(await reach('6', [listening, other([])])).toMatchObject(STEP_BACK);
    expect(await reach('6', [listening])).toMatchObject(STEP_BACK);
    expect(
      await reach('6', [tab([NOTES_ALL_TOPIC, 'room:trip'])])
    ).toMatchObject(STEP_BACK);
    expect(await reach('5', [tab([])])).toBeNull();
    expect(await reach('4', [tab([])])).toMatchObject(STEP_BACK);
    expect(await reach('3', [tab([], 2)])).toBeNull();
  } finally {
    await engine.disconnect();
    raw.close();
  }
});
