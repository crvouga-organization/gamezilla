import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { checkSeededProperty } from '@platform/property-shared/check-property';
import {
  createFaultController,
  type Fault,
  faultyClient,
} from '@platform/sql-client-shared/fault-injecting-sql-client';
import type {
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import fc from 'fast-check';
import {
  createSchema,
  insert,
  READ_ALL,
  type Row,
} from './failover-sql-client-world';
import { closeSample } from './for-each-backend';
import { BUN_SQLITE_FACTORY, EMULATES_SQLITE_FACTORY } from './registry';
import { withConnection, withSqliteFile } from './sqlite-file';
import type { BackendFactory } from './types';

const transactionBoundaries: Fault[] = [
  { kind: 'none' },
  { kind: 'fail', at: 1 },
  { kind: 'lose-connection', at: 2 },
  { kind: 'fail', at: 3 },
  { kind: 'lose-connection', at: 4 },
  { kind: 'ambiguous-commit' },
];
const key = fc.constantFrom('a', 'b', 'c');
const append = fc.record({
  k: key,
  v: fc.string({ minLength: 1, maxLength: 5 }),
});
const remove = fc.record({ k: key, v: fc.constant(null) });
const history = fc
  .shuffledSubarray(transactionBoundaries, {
    minLength: transactionBoundaries.length,
  })
  .chain((order) =>
    fc.tuple(
      ...order.map((fault) =>
        fc.record({
          fault: fc.constant(fault),
          writes: fc.tuple(append, fc.oneof(append, remove)),
        })
      )
    )
  );

type Step = {
  readonly fault: Fault;
  readonly writes: readonly { k: string; v: string | null }[];
};

async function attempt(db: SqlClient, id: string, { fault, writes }: Step) {
  const controller = createFaultController();
  controller.arm(fault);
  const results: RunResult[] = [];
  let outcome: Row[] | Fault['kind'] | 'duplicate';
  try {
    outcome = await faultyClient(db, controller).transaction(async (tx) => {
      for (const { k, v } of writes) {
        const write =
          v === null
            ? sql`DELETE FROM client_kv WHERE k = ${k}`
            : sql`
                INSERT INTO client_kv (k, v) VALUES (${k}, ${v})
                ON CONFLICT (k) DO UPDATE SET v = client_kv.v || excluded.v
              `;
        results.push(await tx.run(write));
      }
      results.push(await tx.run(insert(id, 'applied')));
      return tx.query(READ_ALL);
    });
  } catch (error) {
    if (controller.isInjected(error)) outcome = fault.kind;
    else if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY'
    )
      outcome = 'duplicate';
    else throw error;
  }
  return {
    outcome,
    results,
    commits: controller.commits,
    rows: await db.query(READ_ALL),
  };
}

async function replay(factory: BackendFactory, steps: readonly Step[]) {
  const backend = await factory.open();
  try {
    await createSchema(backend.client);
    const trace = [];
    for (const [index, step] of steps.entries()) {
      const id = `receipt-${String(index)}`;
      const first = await attempt(backend.client, id, step);
      const retry =
        step.fault.kind === 'none'
          ? null
          : await attempt(backend.client, id, {
              ...step,
              fault: { kind: 'none' },
            });
      trace.push({ fault: step.fault, first, retry });
    }
    return trace;
  } finally {
    await closeSample(backend, ['client_kv']);
  }
}

function expectExactlyOneCommit(
  trace: Awaited<ReturnType<typeof replay>>
): void {
  expect(trace).toHaveLength(transactionBoundaries.length);
  let before: Row[] = [];
  for (const { fault, first, retry } of trace) {
    const { kind } = fault;
    expect(retry === null).toBe(kind === 'none');
    expect(first.commits).toBe(
      kind === 'none' || kind === 'ambiguous-commit' ? 1 : 0
    );
    expect(first.outcome).toEqual(kind === 'none' ? first.rows : kind);
    if (first.commits === 0) expect(first.rows).toEqual(before);
    if (retry !== null) {
      expect(first.commits + retry.commits).toBe(1);
      if (kind === 'ambiguous-commit') {
        expect(retry.outcome).toBe('duplicate');
        expect(retry.rows).toEqual(first.rows);
      } else expect(retry.outcome).toEqual(retry.rows);
    }
    before = retry?.rows ?? first.rows;
  }
}

function fidelity(simulation: BackendFactory) {
  return fc.asyncProperty(history, async (steps) => {
    const real = await replay(BUN_SQLITE_FACTORY, steps);
    const simulated = await replay(simulation, steps);
    expectExactlyOneCommit(real);
    for (const [index, observation] of real.entries()) {
      expect(
        simulated[index],
        `SQLite divergence at step ${String(index)} (${observation.fault.kind})`
      ).toEqual(observation);
    }
  });
}

test('emulates-sqlite matches Bun SQLite through transaction faults and retries', async () => {
  await assertProperty(
    'SQLite transaction fidelity',
    fidelity(EMULATES_SQLITE_FACTORY),
    {
      numRuns: 20,
      maxRuns: 40,
    }
  );
});

test('reopening SQLite between retries preserves only the ambiguous commit', async () => {
  const writes = [
    { k: 'value', v: 'B' },
    { k: 'value', v: 'C' },
  ];
  const committed = [
    { k: 'receipt', v: 'applied' },
    { k: 'value', v: 'ABC' },
  ];
  const write = (db: SqlClient, fault: Fault) =>
    attempt(db, 'receipt', { fault, writes });

  await withSqliteFile(async (path) => {
    await withConnection(path, async (db) => {
      await createSchema(db);
      await db.run(insert('value', 'A'));
      const aborted = await write(db, { kind: 'fail', at: 3 });
      expect(aborted.outcome).toBe('fail');
    });
    await withConnection(path, async (db) => {
      expect(await db.query(READ_ALL)).toEqual([{ k: 'value', v: 'A' }]);
      const retry = await write(db, { kind: 'ambiguous-commit' });
      expect(retry.outcome).toBe('ambiguous-commit');
    });
    await withConnection(path, async (db) => {
      expect(await db.query(READ_ALL)).toEqual(committed);
      const retry = await write(db, { kind: 'none' });
      expect(retry.outcome).toBe('duplicate');
    });
    const rows = await withConnection(path, (db) => db.query(READ_ALL));
    expect(rows).toEqual(committed);
  });
});

test('a seeded history detects an emulator that leaks rolled-back writes', async () => {
  const autocommit: BackendFactory = {
    ...EMULATES_SQLITE_FACTORY,
    async open() {
      const backend = await EMULATES_SQLITE_FACTORY.open();
      backend.client.transaction = (body) => body(backend.client);
      return backend;
    },
  };
  const report = await checkSeededProperty(fidelity(autocommit), {
    seed: 73,
    numRuns: 1,
  });
  expect(report.failed).toBe(true);
  expect(String(report.errorInstance)).toContain('SQLite divergence at step');
});
