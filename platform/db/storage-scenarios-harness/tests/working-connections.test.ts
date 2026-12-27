import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { buildChain } from '@platform/db-schema-harness/schema-chain';
import {
  type DrainOutboxResult,
  drainOutbox,
} from '@platform/outbox-shared/drain';
import { CONFLICT_RETRY_ATTEMPTS } from '@platform/sql-client-shared/conflict-retry';
import sql from '@platform/sql-shared/sql';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { openPostgresSchema, openSqliteSchema } from '../src/catalog-store';
import { createBankTables } from '../src/fixture-tables';
import { placeOrder, runRound, startOutbox } from '../src/outbox-world';
import { scheduleOn } from '../src/postgres-cluster';
import { ENGINES, openStore } from '../src/server-store';
import { OPENING_BALANCE } from '../src/transaction-ledger';
import { WorkRefused } from '../src/transaction-work';

async function withDatabase(work: (session: Session) => Promise<void>) {
  const session = await virtualTimeRuntime().open(38);
  try {
    await Promise.all([
      work(session),
      session.scheduler.underlying.runUntilQuiescent(),
    ]);
  } finally {
    await session.dispose();
  }
}

test.each(ENGINES)(
  '%s preserves the cause of a refused transaction on a working connection',
  (engine) =>
    withDatabase(async (session) => {
      const store = await openStore(
        { engine, session, prepare: createBankTables, parts: {} },
        scheduleOn(session)
      );
      session.onDispose(store.close);
      const connection = store.connectionOf(0);
      const client = await connection.client;
      const credit = sql`UPDATE accounts SET balance = balance + 1 WHERE name = 'amber'`;
      const refusal = new WorkRefused('withdrawn by the caller');
      await expect(
        client.transaction(async (tx) => {
          await tx.run(credit);
          throw refusal;
        })
      ).rejects.toBe(refusal);

      await expect(
        client.transaction((tx) =>
          tx.run(sql`UPDATE accounts SET balance = -1 WHERE name = 'amber'`)
        )
      ).rejects.toMatchObject({
        code: engine === 'sqlite' ? 'SQLITE_CONSTRAINT_CHECK' : '23514',
      });

      if (engine === 'sqlite') {
        present(store.failStatement, 'SQLite storage fault')(1);
        await expect(
          client.transaction((tx) => tx.run(credit))
        ).rejects.toMatchObject({
          code: 'SQLITE_IOERR',
        });
      } else {
        const refuse = present(store.refuseNextCommit, 'PostgreSQL conflict');
        let attempts = 0;
        await expect(
          client.transaction(async (tx) => {
            attempts += 1;
            await tx.run(credit);
            refuse();
          })
        ).rejects.toMatchObject({ code: '40001' });
        expect(attempts).toBe(CONFLICT_RETRY_ATTEMPTS);
      }
      expect(connection.isReachable()).toBe(true);
      await client.transaction((tx) => tx.run(credit));
      expect(
        await client.query(
          sql<{
            balance: number;
          }>`SELECT balance FROM accounts WHERE name = 'amber'`
        )
      ).toEqual([{ balance: OPENING_BALANCE + 1 }]);
    })
);

test.each(ENGINES)(
  '%s returns an outbox pass result even when a consumer throws after writing',
  async (engine) => {
    const session = await virtualTimeRuntime().open(38);
    try {
      const reports: DrainOutboxResult[] = [];
      const world = await startOutbox(
        session,
        { engine },
        {
          drainWith: async (deps) => {
            const report = await drainOutbox(deps);
            reports.push(report);
            return report;
          },
        }
      );
      placeOrder(world, 0, 'broken', 'commit');
      await session.waitForIdle();
      runRound(world, 1);
      await session.waitForIdle();
      expect(world.failures.get('order-1')).toBe(1);
      expect(world.mailed.get('order-1')).toBe(1);
      expect(reports).toMatchObject([{ processed: 1, exhausted: 0 }]);
      expect(
        await world.store.committed(
          sql<{ event: string }>`SELECT event FROM effects`
        )
      ).toEqual([]);
    } finally {
      await session.dispose();
    }
  }
);

test.each(['postgres', 'sqlite'] as const)(
  '%s admits simultaneous starts and distinguishes an older schema from contention',
  (engine) =>
    withDatabase(async (session) => {
      const open =
        engine === 'postgres' ? openPostgresSchema : openSqliteSchema;
      const store = open(scheduleOn(session));
      session.onDispose(store.close);
      const versions = buildChain([
        { kind: 'addColumn', table: 0, type: 'text', backfilled: false },
        { kind: 'addIndex', table: 0, column: 1 },
        { kind: 'addIndex', table: 0, column: 0 },
      ]);
      const older = present(versions[0], 'initial schema').schema;
      const current = present(versions[2], 'indexed schema').schema;
      const connections = [store.connect(0), store.connect(1)];
      const clients = await Promise.all(
        connections.map(({ client }) => client)
      );
      for (const schema of [older, current]) {
        await Promise.all(
          clients.map((client) => store.reconcile(client, schema))
        );
      }
      const first = present(clients[0], 'first server');
      const second = present(clients[1], 'second server');
      await first.run(sql`INSERT INTO w (id, c1) VALUES ('one', 'current')`);
      if (engine === 'postgres')
        await expect(store.reconcile(first, older)).rejects.toThrow(
          /reconcile drift:[\s\S]*w\.c1/
        );
      else await store.reconcile(first, older);
      const next = present(versions[3], 'another index').schema;
      if (engine === 'postgres')
        present(
          store.interruptNextIndexBuild,
          'PostgreSQL build interruption'
        )();
      else store.crash(0, 0);
      await expect(store.reconcile(first, next)).rejects.toMatchObject({
        code: engine === 'postgres' ? '57014' : 'SQLITE_IOERR',
      });
      await store.reconcile(second, next);
      expect(await second.query(sql<{ c1: string }>`SELECT c1 FROM w`)).toEqual(
        [{ c1: 'current' }]
      );
      expect(connections.every((connection) => connection.isReachable())).toBe(
        true
      );
      await Promise.all(connections.map((connection) => connection.close()));
    })
);
