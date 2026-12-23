import { expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { checkClientFrameworkInvariants } from '@pkgs/sync-engine-harness-ts/invariants';
import { formatCheckpoint } from '@pkgs/sync-engine-shared-ts/commit-checkpoint';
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
    const violation = await check();
    expect(violation?.invariant, 'checkpoint-monotonic-per-scope').toBe(
      'checkpoint-monotonic-per-scope'
    );
    expect(violation?.detail, 'checkpoint-monotonic-per-scope').toContain(
      'regressed'
    );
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
