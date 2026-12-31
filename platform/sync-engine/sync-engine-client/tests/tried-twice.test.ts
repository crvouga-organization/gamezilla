import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type Mutation,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { createPhone } from './alices-phone';

const imports = defineTable({
  domain: 'crew',
  name: 'crew_imports',
  columns: { batch: 'text', state: 'text', runs: 'integer' },
});

const notes = defineTable({
  domain: 'crew',
  name: 'crew_notes',
  columns: { batch: 'text' },
});

type Batch = { readonly batch: string };

function isBatch(value: unknown): value is Batch {
  return typeof value === 'object' && value !== null && 'batch' in value;
}

const batchOnly = {
  '~standard': {
    version: 1 as const,
    vendor: 'tried-twice',
    validate: (value: unknown) =>
      isBatch(value) ? { value } : { issues: [{ message: 'no batch' }] },
  },
};

async function stateOf(tx: SqlTx): Promise<string | undefined> {
  const [row] = await tx.query(sql<{ state: string }>`
    SELECT state FROM crew_imports WHERE id = ${'import'}
  `);
  return row?.state;
}

async function noteOnce(tx: SqlTx, batch: string): Promise<void> {
  const noted = await tx.run(sql`
    INSERT INTO crew_notes (id, batch) VALUES (${`note-of-${batch}`}, ${batch})
    ON CONFLICT (id) DO NOTHING
  `);
  if (noted.changes === 0)
    throw new MutationError('NOTED', 'This batch has a note already.');
}

async function countRun(tx: SqlTx): Promise<void> {
  await tx.run(sql`
    UPDATE crew_imports SET runs = runs + 1 WHERE id = ${'import'}
  `);
  await stateOf(tx);
}

type Answered = 'by the device' | 'by the server';

function crewChanges(answered: Answered) {
  const kind = {
    args: batchOnly,
    ...(answered === 'by the server' ? { pendingUx: 'pending' as const } : {}),
  };
  const secondTry = Promise.withResolvers<void>();
  let tries = 0;
  return {
    startUnlessRunning: defineMutation({
      ...kind,
      name: 'startUnlessRunning',
      async run({ tx }, { batch }: Batch) {
        await tx.run(sql`
          INSERT INTO crew_imports (id, batch, state, runs)
          VALUES (${'import'}, ${batch}, 'running', 1)
          ON CONFLICT (id) DO UPDATE SET
            batch = excluded.batch, state = excluded.state,
            runs = crew_imports.runs + 1
          WHERE crew_imports.state <> 'running'
        `);
        await stateOf(tx);
        await noteOnce(tx, batch);
      },
    }),
    count: defineMutation({
      ...kind,
      name: 'count',
      async run({ tx }, { batch }: Batch) {
        await countRun(tx);
        await noteOnce(tx, batch);
      },
    }),
    refuseWhileRunning: defineMutation({
      ...kind,
      name: 'refuseWhileRunning',
      async run({ tx }, { batch }: Batch) {
        if ((await stateOf(tx)) === 'running')
          throw new MutationError('RUNNING', 'An import is running.');
        await tx.run(sql`
          UPDATE crew_imports SET state = 'running' WHERE id = ${'import'}
        `);
        await stateOf(tx);
        await noteOnce(tx, batch);
      },
    }),
    countBesideTheNote: defineMutation({
      ...kind,
      name: 'countBesideTheNote',
      async run({ tx }, { batch }: Batch) {
        tries += 1;
        if (tries === 2) secondTry.resolve();
        const turn = tries === 1 ? secondTry.promise : Promise.resolve();
        await Promise.all([noteOnce(tx, batch), turn.then(() => countRun(tx))]);
      },
    }),
    tries: () => tries,
  };
}

type Import = {
  readonly batch: string;
  readonly state: string;
  readonly runs: number;
};

async function openCrewPhone(answered: Answered) {
  const { tries, ...changes } = crewChanges(answered);
  const { db, env } = await createPhone('2026-12-17T10:00:00.000Z');
  await migrateLocalSchema(db, {
    domainSchema: registerTables([imports, notes]),
    cacheTableNames: ['crew_imports', 'crew_notes'],
  });
  const now = env.now().toISOString();
  await db.run(sql`
    INSERT INTO crew_imports (id, batch, state, runs, created_at, updated_at)
    VALUES (${'import'}, 'first', 'done', 1, ${now}, ${now})
  `);
  const client = createMutationClient({
    db,
    registry: changes,
    env,
    ids: { clientId: 'phone' },
    connectivity: { isOnline: () => true },
    createId: env.createId,
  });
  return {
    db,
    changes,
    tries,
    save: (mutation: Mutation<Batch>) =>
      client.mutate(mutation, { batch: 'second' }),
  };
}

async function importOn(db: SqlClient): Promise<Import | undefined> {
  const [row] = await db.query(sql<Import>`
    SELECT batch, state, runs FROM crew_imports WHERE id = ${'import'}
  `);
  return row;
}

async function notedAsOwn(db: SqlClient): Promise<readonly string[]> {
  const rows = await db.query(sql<{ table_name: string; row_id: string }>`
    SELECT table_name, row_id FROM sync_engine_optimistic_peer_rows
    WHERE deleted_at IS NULL ORDER BY table_name, row_id
  `);
  return rows.map(({ table_name, row_id }) => `${table_name}/${row_id}`);
}

describe.each<Answered>(['by the device', 'by the server'])(
  'a change that looks at what its own write did, answered %s',
  (answered) => {
    let phone: Awaited<ReturnType<typeof openCrewPhone>>;
    beforeEach(async () => {
      phone = await openCrewPhone(answered);
    });
    afterEach(() => phone.db.disconnect());

    // regression: a-change-tried-twice-saw-its-own-first-try
    test('is known to have written every row it wrote', async () => {
      const { changes, db, save } = phone;
      expect(await save(changes.startUnlessRunning)).toMatchObject({
        ok: true,
      });

      expect(await importOn(db)).toEqual({
        batch: 'second',
        state: 'running',
        runs: 2,
      });
      expect(await notedAsOwn(db)).toEqual([
        'crew_imports/import',
        'crew_notes/note-of-second',
      ]);
    });

    test('counts once', async () => {
      const { changes, db, save } = phone;
      expect(await save(changes.count)).toMatchObject({ ok: true });

      expect((await importOn(db))?.runs).toBe(2);
    });

    test('is not refused because of what it wrote itself', async () => {
      const { changes, db, save } = phone;
      expect(await save(changes.refuseWhileRunning)).toMatchObject({
        ok: true,
      });

      expect((await importOn(db))?.state).toBe('running');
    });

    test('has no part of its first try write once it was started again', async () => {
      const { changes, db, save, tries } = phone;
      expect(await save(changes.countBesideTheNote)).toMatchObject({
        ok: true,
      });

      expect(tries()).toBe(2);
      expect((await importOn(db))?.runs).toBe(2);
    });

    test('leaves nothing behind when it is refused', async () => {
      const { changes, db, save } = phone;
      await db.run(sql`
        INSERT INTO crew_notes (id, batch) VALUES ('note-of-second', 'second')
      `);
      expect(await save(changes.count)).toMatchObject({
        ok: false,
        failures: [{ code: 'NOTED' }],
      });

      expect((await importOn(db))?.runs).toBe(1);
      expect(await notedAsOwn(db)).toEqual([]);
    });
  }
);
