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
    connect: () => Promise.resolve(undefined),
    end: () => Promise.resolve(undefined),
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
  const leakedTx = await db.transaction((tx) => {
    void tx.query(sql<{ n: number }>`SELECT 42 AS n`);
    return Promise.resolve(tx);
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
  await expect(leakedTx.transaction(() => Promise.resolve(1))).rejects.toThrow(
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

function pgError(
  code: string,
  message: string
): Error & { readonly code: string } {
  return Object.assign(new Error(message), { code });
}

function errorCodeOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'code' in value
    ? value.code
    : undefined;
}

test('SqlClientImplPgClient preserves 40001 when a sibling pipelined query throws 25P02 first', async () => {
  const executed: string[] = [];
  const client: Client = {
    pipeline: true,
    connect: () => Promise.resolve(undefined),
    end: () => Promise.resolve(undefined),
    query: async <T extends QueryResultRow = QueryResultRow>(
      text: string
    ): Promise<QueryResult<T>> => {
      executed.push(text.trim());
      if (text.includes('outbox_events')) {
        await yieldMicrotasks(3);
        throw pgError(
          '40001',
          'could not serialize access due to concurrent update'
        );
      }
      if (text.includes('outbox_deliveries')) {
        await yieldMicrotasks(1);
        throw pgError(
          '25P02',
          'current transaction is aborted, commands ignored until end of transaction block'
        );
      }
      await yieldMicrotasks(1);
      return { rows: [], rowCount: 0, fields: [] };
    },
  };
  const db = new SqlClientImplPgClient(
    client,
    createPostgresDbScope('public'),
    false
  );

  let caught: unknown;
  try {
    await db.transaction(async (tx) => {
      await Promise.all([
        tx.run(sql`SELECT 1 AS outbox_events`),
        tx.run(sql`SELECT 1 AS outbox_deliveries`),
      ]);
    });
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  expect(errorCodeOf(caught)).toBe('40001');
  expect(executed).toContain('ROLLBACK');
});

test('SqlClientImplPgClient preserves 40001 from a pipelined COMMIT when an in-flight statement throws 25P02', async () => {
  const executed: string[] = [];
  const client: Client = {
    pipeline: true,
    connect: () => Promise.resolve(undefined),
    end: () => Promise.resolve(undefined),
    query: async <T extends QueryResultRow = QueryResultRow>(
      text: string
    ): Promise<QueryResult<T>> => {
      executed.push(text.trim());
      if (text.trim() === 'COMMIT') {
        await yieldMicrotasks(3);
        throw pgError(
          '40001',
          'could not serialize access due to read/write dependencies'
        );
      }
      if (text.includes('secondary')) {
        await yieldMicrotasks(1);
        throw pgError(
          '25P02',
          'current transaction is aborted, commands ignored until end of transaction block'
        );
      }
      await yieldMicrotasks(1);
      return { rows: [], rowCount: 0, fields: [] };
    },
  };
  const db = new SqlClientImplPgClient(
    client,
    createPostgresDbScope('public'),
    false
  );

  let caught: unknown;
  try {
    await db.transaction(async (tx) => {
      const pending = tx.run(sql`SELECT 1 AS secondary`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    });
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  expect(errorCodeOf(caught)).toBe('40001');
  expect(executed).not.toContain('ROLLBACK');
});

test('SqlClientImplPgClient pipelines BEGIN with Wave 1 and COMMIT with the final wave in serializable-pipelined-begin mode', async () => {
  const tracker = createWaveTrackingPgClient({ pipeline: true });
  const db = new SqlClientImplPgClient(
    tracker.client,
    createPostgresDbScope('public'),
    false
  );

  await db.transaction(async (tx) => {
    await tx.query(sql<{ n: number }>`SELECT 1 AS n`);
    const write = tx.run(sql`SELECT 2 AS n`);
    expect(schedulePipelinedCommit(tx)).toBe(true);
    await write;
  }, 'serializable-pipelined-begin');

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT 1 AS n',
    'SELECT 2 AS n',
    'COMMIT',
  ]);
  expect(tracker.waves()).toBe(2);
  expect(tracker.phases).toEqual([1, 1, 2, 2]);
});

test('SqlClientImplPgClient surfaces BEGIN failure without ROLLBACK in serializable-pipelined-begin mode', async () => {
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
      const pending = tx.query(sql<{ n: number }>`SELECT 1 AS n`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    }, 'serializable-pipelined-begin')
  ).rejects.toThrow('boom:BEGIN');

  expect(tracker.executed).not.toContain('ROLLBACK');
});

test('SqlClientImplPgClient rolls back cleanly when a body query fails in serializable-pipelined-begin mode', async () => {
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
    }, 'serializable-pipelined-begin')
  ).rejects.toThrow('boom:SELECT fail');

  expect(tracker.executed).toEqual([
    'BEGIN ISOLATION LEVEL SERIALIZABLE',
    'SELECT fail',
    'ROLLBACK',
  ]);
});

test('SqlClientImplPgClient swallows pipelined COMMIT rejection when BEGIN also fails in serializable-pipelined-begin mode', async () => {
  const executed: string[] = [];
  const client: Client = {
    pipeline: true,
    connect: () => Promise.resolve(undefined),
    end: () => Promise.resolve(undefined),
    query: async <T extends QueryResultRow = QueryResultRow>(
      text: string
    ): Promise<QueryResult<T>> => {
      const trimmed = text.trim();
      executed.push(trimmed);
      await yieldMicrotasks(1);
      if (trimmed.startsWith('BEGIN') || trimmed === 'COMMIT') {
        throw new Error(`boom:${trimmed}`);
      }
      if (trimmed.includes('fail_body')) {
        throw new Error('boom:body');
      }
      return { rows: [], rowCount: 0, fields: [] };
    },
  };
  const db = new SqlClientImplPgClient(
    client,
    createPostgresDbScope('public'),
    false
  );

  await expect(
    db.transaction(async (tx) => {
      const pending = tx.query(sql<{ n: number }>`SELECT 1 AS ok`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    }, 'serializable-pipelined-begin')
  ).rejects.toThrow('boom:BEGIN');

  await expect(
    db.transaction(async (tx) => {
      const pending = tx.query(sql<{ n: number }>`SELECT 1 AS fail_body`);
      expect(schedulePipelinedCommit(tx)).toBe(true);
      await pending;
    }, 'serializable-pipelined-begin')
  ).rejects.toThrow('boom:BEGIN');

  expect(executed).not.toContain('ROLLBACK');
});
