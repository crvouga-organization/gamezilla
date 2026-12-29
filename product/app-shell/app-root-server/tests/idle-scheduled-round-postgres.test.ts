import { expect, test } from 'bun:test';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import { openScheduledOutbox } from './scheduled-outbox-fixture';

const IDLE_ROUND_STATEMENTS = 13;
const IDLE_NON_PRUNE_ROUND_STATEMENTS = 10;
const IDLE_SAVED_CHANGES_ROUND_STATEMENTS = 13;

function countingStatements(db: SqlClient) {
  const statements: string[] = [];
  const counted = <T extends SqlTx>(tx: T): Pick<SqlTx, 'query' | 'run'> => ({
    query: (query) => {
      statements.push(query.text);
      return tx.query(query);
    },
    run: (query) => {
      statements.push(query.text);
      return tx.run(query);
    },
  });
  const client: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (query) => db.prepare(query),
    ...counted(db),
    transaction: (fn) => db.transaction((tx) => fn({ ...tx, ...counted(tx) })),
  };
  return { client, statements };
}

// regression: idle-round-ran-a-full-delivery-pass
test('a round with nothing due asks once per sweep instead of running delivery passes', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    const idle = countingStatements(h.db);
    expect(await h.round(idle.client)).toBe(0);
    expect(
      idle.statements.filter((text) => text.includes('due_work'))
    ).toHaveLength(3);
    expect(idle.statements.length).toBeLessThanOrEqual(IDLE_ROUND_STATEMENTS);
  } finally {
    await h.db.disconnect();
  }
});

test('non-prune background rounds skip 7-day report retirement until the 10-minute prune cadence', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    h.advance(60_000);
    const nonPrune = countingStatements(h.db);
    expect(await h.round(nonPrune.client)).toBe(0);
    expect(
      nonPrune.statements.some((text) => text.includes('friends_reports'))
    ).toBe(false);
    expect(nonPrune.statements.length).toBeLessThanOrEqual(
      IDLE_NON_PRUNE_ROUND_STATEMENTS
    );

    h.advance(8 * 60_000);
    const prune = countingStatements(h.db);
    expect(await h.round(prune.client)).toBe(0);
    expect(
      prune.statements.some((text) => text.includes('friends_reports'))
    ).toBe(true);
    expect(prune.statements.length).toBeLessThanOrEqual(IDLE_ROUND_STATEMENTS);
  } finally {
    await h.db.disconnect();
  }
});

test('receipts of saved changes are looked after once in ten minutes, away from the other records', async () => {
  const h = await openScheduledOutbox();
  try {
    await h.round();
    const minutesWithReceipts: number[] = [];
    for (let minute = 1; minute <= 10; minute++) {
      h.advance(60_000);
      const idle = countingStatements(h.db);
      await h.round(idle.client);
      if (!idle.statements.some((text) => text.includes('known_mutations')))
        continue;
      minutesWithReceipts.push(minute);
      expect(idle.statements.length).toBeLessThanOrEqual(
        IDLE_SAVED_CHANGES_ROUND_STATEMENTS
      );
      expect(
        idle.statements.some((text) => text.includes('friends_reports'))
      ).toBe(false);
    }
    expect(minutesWithReceipts).toHaveLength(1);
  } finally {
    await h.db.disconnect();
  }
});
