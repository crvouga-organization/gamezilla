import { expect, test } from 'bun:test';
import { SqlClientImplPgClient } from '@pkgs/sql-client-postgres-shared-ts/impl-pg-client';
import type {
  Client,
  QueryResult,
  QueryResultRow,
} from '@pkgs/sql-client-postgres-shared-ts/pg-types';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import sql from '@pkgs/sql-root-shared-ts/sql';

async function yieldMicrotasks(steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await Promise.resolve();
  }
}

function createWaveTrackingPgClient(options: {
  readonly pipeline: boolean;
  readonly failOn?: string;
}) {
  let inFlight = 0;
  let waves = 0;
  const executed: string[] = [];
  const phases: number[] = [];
  const client: Client = {
    pipeline: options.pipeline,
    connect: async () => undefined,
    end: async () => undefined,
    query: async <T extends QueryResultRow = QueryResultRow>(
      text: string
    ): Promise<QueryResult<T>> => {
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      executed.push(text.trim());
      phases.push(waves);
      await yieldMicrotasks(2);
      inFlight -= 1;
      if (options.failOn !== undefined && text.includes(options.failOn)) {
        throw new Error(`boom:${options.failOn}`);
      }
      const rows: T[] = [];
      return { rows, rowCount: 0, fields: [] };
    },
  };
  return {
    client,
    executed,
    phases,
    waves: () => waves,
  };
}

test('SqlClientImplPgClient requires an acknowledged BEGIN before opening the query and commit waves', async () => {
  const tracker = createWaveTrackingPgClient({ pipeline: true });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await db.transaction(async (tx) => {
    await tx.query(sql<{ n: number }>`SELECT 1 AS n`);
  });

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 1 AS n',
    'COMMIT',
  ]);
  expect(tracker.waves()).toBe(3);
  expect(tracker.phases).toEqual([1, 2, 3]);
});

test('SqlClientImplPgClient rolls back cleanly when a pipelined transaction body throws', async () => {
  const tracker = createWaveTrackingPgClient({
    pipeline: true,
    failOn: 'SELECT fail',
  });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await expect(
    db.transaction(async (tx) => {
      await tx.query(sql<{ n: number }>`SELECT fail`);
    })
  ).rejects.toThrow('boom:SELECT fail');

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT fail',
    'ROLLBACK',
  ]);
});

test('SqlClientImplPgClient skips ROLLBACK when pipelined BEGIN itself fails', async () => {
  const tracker = createWaveTrackingPgClient({
    pipeline: true,
    failOn: 'BEGIN',
  });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await expect(
    db.transaction(async (tx) => {
      await tx.query(sql<{ n: number }>`SELECT 1`);
    })
  ).rejects.toThrow('boom:BEGIN');

  expect(tracker.executed).not.toContain('ROLLBACK');
});

test('SqlClientImplPgClient drains un-awaited in-flight tx queries before COMMIT and rejects post-completion tx calls', async () => {
  const tracker = createWaveTrackingPgClient({ pipeline: false });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );
  const leakedTx = await db.transaction(async (tx) => {
    void tx.query(sql<{ n: number }>`SELECT 42 AS n`);
    return tx;
  });

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 42 AS n',
    'COMMIT',
  ]);
  await expect(leakedTx.query(sql<{ n: number }>`SELECT 99`)).rejects.toThrow(
    'Transaction has already ended'
  );
  await expect(leakedTx.run(sql`SELECT 99`)).rejects.toThrow(
    'Transaction has already ended'
  );
  await expect(
    leakedTx.prepare(sql<{ n: number }>`SELECT 99`).query()
  ).rejects.toThrow('Transaction has already ended');
  await expect(leakedTx.transaction(async () => 1)).rejects.toThrow(
    'Transaction has already ended'
  );
  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 42 AS n',
    'COMMIT',
  ]);
});

test('SqlClientImplPgClient pipelines COMMIT with the final wave when scheduled and blocks later queries', async () => {
  const tracker = createWaveTrackingPgClient({ pipeline: true });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  let postSealError: unknown;
  await db.transaction(async (tx) => {
    const query = tx.query(sql<{ n: number }>`SELECT 1 AS n`);
    expect(schedulePipelinedCommit(tx)).toBe(true);
    try {
      await tx.query(sql<{ n: number }>`SELECT 2 AS n`);
    } catch (error) {
      postSealError = error;
    }
    await query;
  });

  expect(postSealError).toBeInstanceOf(Error);
  if (postSealError instanceof Error) {
    expect(postSealError.message).toContain('Transaction has already ended');
  }
  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 1 AS n',
    'COMMIT',
  ]);
  expect(tracker.waves()).toBe(2);
  expect(tracker.phases).toEqual([1, 2, 2]);
});

test('SqlClientImplPgClient surfaces the original error without duplicate ROLLBACK when a final query fails before pipelined COMMIT', async () => {
  const tracker = createWaveTrackingPgClient({
    pipeline: true,
    failOn: 'SELECT fail',
  });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await expect(
    db.transaction(async (tx) => {
      const pending = tx.query(sql<{ n: number }>`SELECT fail`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    })
  ).rejects.toThrow('boom:SELECT fail');

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT fail',
    'COMMIT',
  ]);
  expect(tracker.executed).not.toContain('ROLLBACK');
});

test('SqlClientImplPgClient propagates pipelined COMMIT failure without sending ROLLBACK', async () => {
  const tracker = createWaveTrackingPgClient({
    pipeline: true,
    failOn: 'COMMIT',
  });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await expect(
    db.transaction(async (tx) => {
      const pending = tx.query(sql<{ n: number }>`SELECT 1 AS n`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    })
  ).rejects.toThrow('boom:COMMIT');

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 1 AS n',
    'COMMIT',
  ]);
});
