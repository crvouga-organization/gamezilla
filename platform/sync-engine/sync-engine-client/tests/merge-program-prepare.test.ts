import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import {
  AST_MUTATION_SQL,
  createMutationClient,
} from '@platform/sync-engine-client/create-mutation-client';
import { applyFullMerge } from '@platform/sync-engine-client/merge';
import { registerMergeProgram } from '@platform/sync-engine-client/merge-preparation';
import { bindTxToDb } from '@platform/sync-engine-client/merge-upsert';
import {
  prepareMergeReplay,
  prepareMergeTables,
  runMergeProgram,
} from '@platform/sync-engine-client/run-merge-program';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import {
  isPackedTables,
  packQueryBatch,
} from '@platform/sync-engine-wire-client/query-wire-response';
import { programDb } from './merge-program.fixture';

const notes = defineTable({
  domain: 'prepare',
  name: 'prepare_notes',
  columns: { body: 'text' },
});
const notesSchema = registerTables([notes]);

const saveNote = defineMutation({
  name: 'savePrepareNote',
  args: {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) => {
        if (
          typeof value === 'object' &&
          value !== null &&
          'id' in value &&
          'body' in value &&
          typeof value.id === 'string' &&
          typeof value.body === 'string'
        ) {
          return { value: { id: value.id, body: value.body } };
        }
        return { issues: [{ message: 'invalid args' }] };
      },
    },
  },
  async run({ tx }, args) {
    await tx.run(sql`
      INSERT INTO prepare_notes (id, body)
      VALUES (${args.id}, ${args.body})
      ON CONFLICT (id) DO UPDATE SET body = excluded.body
    `);
  },
});

function noteRow(body: string) {
  return {
    id: 'n1',
    body,
    created_at: '2026-12-26T00:00:00.000Z',
    updated_at: '2026-12-26T00:00:00.000Z',
    deleted_at: null,
  };
}

function packedNoteTables(checkpoint: string, hash: string, body: string) {
  const response = {
    status: 'ok' as const,
    checkpoint,
    hash,
    tables: { prepare_notes: [noteRow(body)] },
  };
  const [packed] = packQueryBatch(
    [response],
    new Blob([JSON.stringify({ responses: [response] })])
  );
  if (packed?.status !== 'ok' || !('tables' in packed)) {
    throw new Error('Expected packed query response');
  }
  return packed.tables;
}

function createObservedDb(raw: SqlClient) {
  let inTx = false;
  let pragmaQueries = 0;
  const countQuery = <T extends Record<string, unknown>>(
    client: SqlClient,
    q: Sql<T>
  ) => {
    if (/^\s*PRAGMA\s+table_info\b/i.test(q.sql)) pragmaQueries += 1;
    return client.query(q);
  };
  const db: SqlClient = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    query: (q) => countQuery(raw, q),
    run: (q) => raw.run(q),
    prepare: (q) => raw.prepare(q),
    transaction: async (fn) => {
      inTx = true;
      try {
        return await raw.transaction((tx) => {
          const observedTx: SqlClient = {
            connect: () => tx.connect(),
            disconnect: () => tx.disconnect(),
            query: (q) => countQuery(tx, q),
            run: (q) => tx.run(q),
            prepare: (q) => tx.prepare(q),
            transaction: (innerFn) => innerFn(observedTx),
          };
          bindTxToDb(observedTx, raw);
          return fn(observedTx);
        });
      } finally {
        inTx = false;
      }
    },
  };
  return { db, isInTx: () => inTx, pragmaQueries: () => pragmaQueries };
}

function corruptPackedPayloadInTx(
  input: Parameters<typeof runMergeProgram>[1]
): Parameters<typeof runMergeProgram>[1] {
  if (input.work.kind !== 'full' || !isPackedTables(input.work.input.tables)) {
    return input;
  }
  return {
    ...input,
    work: {
      ...input.work,
      input: {
        ...input.work.input,
        tables: {
          ...input.work.input.tables,
          bytes: new Blob(['not valid json']),
        },
      },
    },
  };
}

function createPreparedProgramDb(args: {
  readonly observed: ReturnType<typeof createObservedDb>;
  readonly createId: () => string;
  readonly registry: MutationRegistry;
}) {
  let replayLoads = 0;
  let replayLoadedInTx = false;
  const preparedTargets: string[] = [];
  const loadReplay = async () => {
    replayLoads += 1;
    if (args.observed.isInTx()) replayLoadedInTx = true;
    return { registry: args.registry, services: {} };
  };
  const db = programDb(
    args.observed.db,
    (tx, input) =>
      runMergeProgram(
        tx,
        corruptPackedPayloadInTx(input),
        args.createId,
        loadReplay
      ),
    async (input) => {
      preparedTargets.push(input.target);
      if (input.target === 'replay') {
        await prepareMergeReplay(loadReplay, input.gamesLoaded);
      } else if (input.target === 'packed-tables') {
        await prepareMergeTables(loadReplay, input);
      }
    }
  );
  return {
    db,
    preparedTargets,
    replayLoads: () => replayLoads,
    replayLoadedInTx: () => replayLoadedInTx,
  };
}

async function openPreparedMergeFixture() {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await ensureFrameworkSchema(raw);
  await reconcileSqliteSchema(raw, notesSchema);
  let seq = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${(++seq).toString(16).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    createId,
  };
  const observed = createObservedDb(raw);
  const registry: MutationRegistry = { [saveNote.name]: saveNote };
  const harness = createPreparedProgramDb({ observed, createId, registry });
  const bus = createTableChangeBus();
  const appDb = createTableChangeSqlClient(harness.db, bus);
  const mutationClient = createMutationClient({
    db: appDb,
    env,
    ids: { clientId: 'device-1' },
    connectivity: { isOnline: () => true },
    createId,
  });
  registerMergeProgram(env, 'program-test.js', false);
  return {
    raw,
    deps: { db: harness.db, registry: {}, env, bus, clientId: 'device-1' },
    mutationClient,
    observed,
    preparedTargets: harness.preparedTargets,
    replayLoads: harness.replayLoads,
    replayLoadedInTx: harness.replayLoadedInTx,
  };
}

test('merge programs prepare packed snapshots and replay context outside the transaction and cache table metadata across merges', async () => {
  const fixture = await openPreparedMergeFixture();
  const astBefore = AST_MUTATION_SQL.peek();
  try {
    expect(
      (
        await fixture.mutationClient.mutate(saveNote, {
          id: 'n1',
          body: 'mine',
        })
      ).ok
    ).toBe(true);

    expect(
      await applyFullMerge(fixture.deps, {
        scopeHash: 'scope-1',
        checkpoint: '1',
        hash: 'h1',
        tables: packedNoteTables('1', 'h1', 'server-v1'),
      })
    ).toBe('applied');
    expect(fixture.preparedTargets).toEqual([
      'base',
      'packed-tables',
      'replay',
    ]);
    expect(fixture.replayLoads()).toBe(1);
    expect(fixture.replayLoadedInTx()).toBe(false);
    const pragmasAfterFirstMerge = fixture.observed.pragmaQueries();
    expect(pragmasAfterFirstMerge).toBeGreaterThan(0);

    expect(
      await applyFullMerge(fixture.deps, {
        scopeHash: 'scope-1',
        checkpoint: '2',
        hash: 'h2',
        tables: packedNoteTables('2', 'h2', 'server-v2'),
      })
    ).toBe('applied');
    expect(fixture.preparedTargets).toEqual([
      'base',
      'packed-tables',
      'replay',
      'packed-tables',
    ]);
    expect(fixture.replayLoads()).toBe(1);
    expect(fixture.replayLoadedInTx()).toBe(false);
    expect(fixture.observed.pragmaQueries()).toBe(pragmasAfterFirstMerge);
    expect(AST_MUTATION_SQL.peek()).toBe(astBefore);
    expect(
      await fixture.raw.query<{ body: string }>(
        sql`SELECT body FROM prepare_notes WHERE id = ${'n1'}`
      )
    ).toEqual([{ body: 'mine' }]);
  } finally {
    await fixture.raw.disconnect();
  }
});
