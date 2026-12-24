// @io-wall-ok timers
import { expect, test } from 'bun:test';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { conflictHost } from './mutation-conflict-fixture';

const conflict = () =>
  Object.assign(new Error('could not serialize access'), { code: '40001' });
const aborted = () =>
  Object.assign(new Error('current transaction is aborted'), { code: '25P02' });

function failingFrom(
  db: SqlClient,
  firstToFail: number,
  sent: string[]
): SqlClient {
  return propagateRequestMeta<SqlClient>(db, {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    prepare: (q) => db.prepare(q),
    transaction: (body) =>
      db.transaction((tx) => {
        const send = <R>(text: string, statement: () => Promise<R>) => {
          const at = sent.push(text) - 1;
          if (at < firstToFail) return statement();
          const refused = Promise.reject<R>(
            at === firstToFail ? conflict() : aborted()
          );
          void refused.catch(() => undefined);
          return refused;
        };
        return body(
          propagateRequestMeta<SqlClient>(tx, {
            connect: () => tx.connect(),
            disconnect: () => tx.disconnect(),
            query: (q) => send(q.sql, () => tx.query(q)),
            run: (q) => send(q.sql, () => tx.run(q)),
            prepare: (q) => tx.prepare(q),
            transaction: (nested) => tx.transaction(nested),
          })
        );
      }),
  });
}

// regression: failed-save-stops-server
test('a save that is refused at any statement leaves no failure unheard', async () => {
  const unheard: string[] = [];
  let failing = 0;
  const note = (reason: unknown) => unheard.push(`${failing}: ${reason}`);
  process.on('unhandledRejection', note);
  try {
    const statements: string[] = [];
    const whole = await conflictHost(
      [],
      undefined,
      (db) => failingFrom(db, Number.POSITIVE_INFINITY, statements),
      (db) => db.query(sql<{ signed_in: number }>`SELECT 1 AS signed_in`)
    );
    expect((await whole.post()).status).toBe(200);
    await whole.db.disconnect();
    expect(statements.length).toBeGreaterThanOrEqual(3);
    for (const [index] of statements.entries()) {
      failing = index;
      const host = await conflictHost(
        [],
        undefined,
        (db) => failingFrom(db, failing, []),
        (db) => db.query(sql<{ signed_in: number }>`SELECT 1 AS signed_in`)
      );
      expect((await host.post()).status).toBe(500);
      await Bun.sleep(0);
      await host.db.disconnect();
    }
    expect(unheard).toEqual([]);
  } finally {
    process.off('unhandledRejection', note);
  }
});
