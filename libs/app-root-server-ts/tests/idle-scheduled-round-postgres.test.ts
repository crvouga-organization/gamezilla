import { expect, test } from 'bun:test';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { openScheduledOutbox } from './scheduled-outbox-fixture';

const IDLE_ROUND_STATEMENTS = 13;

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
