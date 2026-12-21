import { expect, test } from 'bun:test';
import { consumeQuotaMutation } from '@libs/permissions-shared-ts/consume-quota-mutation';
import { requireChargedInMutation } from '@libs/permissions-shared-ts/mutation-permission';
import { CASE_NOW_MS, DMN_INPUT } from '@libs/permissions-shared-ts/people';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  mutationEnvFor,
  openConformanceDb,
  seedAccess,
} from '@libs/permissions-shared-ts/world';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';

const billingSubscriptionsFixture = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

function waveTrackingTx(db: SqlTx) {
  let inFlight = 0;
  let waves = 0;
  const track = async <T>(exec: () => Promise<T>): Promise<T> => {
    if (inFlight === 0) waves += 1;
    inFlight += 1;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      inFlight -= 1;
    }
  };
  const tx: SqlTx = {
    query: (q) => track(() => db.query(q)),
    run: (q) => track(() => db.run(q)),
  };
  return { tx, waveCount: () => waves };
}

test('consumeQuota completes in 2 waves and requireChargedInMutation completes in 1 wave without AST fallback', async () => {
  const db = await openConformanceDb([billingSubscriptionsFixture]);
  try {
    await seedAccess(db, {
      input: { [DMN_INPUT.who]: 'guest' },
      nowMs: CASE_NOW_MS,
    });
    const env = mutationEnvFor('guest', CASE_NOW_MS);

    const consumeTracked = waveTrackingTx(db);
    let consumeAst = false;
    const consumeWrapped = wrapMutationDbWithFallback(
      attachRequestReadScope(consumeTracked.tx),
      env,
      () => {
        consumeAst = true;
        return Promise.reject(new Error('unexpected AST fallback'));
      }
    );
    await consumeQuotaMutation.run(
      { tx: consumeWrapped.tx, env },
      {
        id: 'quota-row-1',
        quota: ACTION.puzzleRatedSolve,
        idempotencyKey: `${ACTION.puzzleRatedSolve}:p1:start-1`,
        amount: 1,
      }
    );
    expect(consumeTracked.waveCount()).toBeLessThanOrEqual(2);
    expect(consumeAst).toBe(false);

    const chargedTracked = waveTrackingTx(db);
    let chargedAst = false;
    const chargedWrapped = wrapMutationDbWithFallback(
      attachRequestReadScope(chargedTracked.tx),
      env,
      () => {
        chargedAst = true;
        return Promise.reject(new Error('unexpected AST fallback'));
      }
    );
    await requireChargedInMutation(
      { tx: chargedWrapped.tx, env },
      {
        quota: ACTION.puzzleRatedSolve,
        keyPrefix: `${ACTION.puzzleRatedSolve}:p1:`,
      }
    );
    expect(chargedTracked.waveCount()).toBe(1);
    expect(chargedAst).toBe(false);

    const rows = await db.query(sql<{ readonly id: string }>`
      SELECT id FROM permissions_quota_ledger WHERE id = ${'quota-row-1'}
    `);
    expect(rows).toEqual([{ id: 'quota-row-1' }]);
  } finally {
    await db.disconnect();
  }
});
