import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { migrateLocalSchema } from '@platform/sync-engine-client/local-schema-migrate';
import {
  applyFullMerge,
  applyRowImages,
} from '@platform/sync-engine-client/merge';
import { fenceSave, readAtRisk } from '@platform/sync-engine-client/save-fence';
import type { Held } from '@platform/sync-engine-client/scope-progress';
import {
  outdateEarlierAnswers,
  readHeldOf,
} from '@platform/sync-engine-client/scope-progress';
import { createSweepEntry } from '@platform/sync-engine-client/subscription-pending';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import { mustAskAgain } from '@platform/sync-engine-client/sweep-answers';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { markPendingForCacheReplay } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';

const AT = '2026-12-01T00:00:00.000Z';
const TABLES = ['first_notes', 'first_labels'];

const readNotes = {
  ...defineQuery({
    hydrates: ['first_notes'],
    name: 'firstNotes',
    run: async () => ({ first_notes: [] }),
  }),
  hydrates: ['first_notes'],
};

const args = {
  '~standard': {
    version: 1 as const,
    vendor: 'example',
    validate: () => ({ value: {} }),
  },
};

const mutationInto = (name: string, table: 'first_notes' | 'first_labels') =>
  defineMutation({
    name,
    args,
    async run({ tx }) {
      await (table === 'first_notes'
        ? tx.run(sql`INSERT INTO first_notes (id, body) VALUES ('n1', 'mine')
            ON CONFLICT (id) DO UPDATE SET body = excluded.body`)
        : tx.run(sql`INSERT INTO first_labels (id, body) VALUES ('l1', 'mine')
            ON CONFLICT (id) DO UPDATE SET body = excluded.body`));
    },
  });

const writeNote = mutationInto('writeFirstNote', 'first_notes');
const writeLabel = mutationInto('writeFirstLabel', 'first_labels');
const registry = { writeFirstNote: writeNote, writeFirstLabel: writeLabel };

const noteSaying = (body: string) => ({
  first_notes: [
    { id: 'n1', body, created_at: AT, updated_at: AT, deleted_at: null },
  ],
});

async function openDevice() {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await migrateLocalSchema(db, {
    domainSchema: registerTables(
      TABLES.map((name) =>
        defineTable({ domain: 'first', name, columns: { body: 'text' } })
      )
    ),
    cacheTableNames: TABLES,
  });
  let ids = 0;
  const createId = () =>
    `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;
  const env = {
    actorId: 'alice',
    deviceId: 'device',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(AT),
    createId,
  };
  const bus = createTableChangeBus();
  const deps = { db, registry, env, bus, clientId: 'device' };
  const client = createMutationClient({
    db,
    registry,
    env,
    ids: { clientId: 'device' },
    connectivity: { isOnline: () => true },
    createId,
  });
  const answer = (body: string, heldWhenAsked: Held) =>
    applyFullMerge(deps, {
      scopeHash: 'notes-scope',
      queryName: 'firstNotes',
      checkpoint: '99',
      heldWhenAsked,
      hash: body,
      tables: noteSaying(body),
    });
  const shown = async () => {
    const rows = await db.query(
      sql<{ body: string }>`SELECT body FROM first_notes WHERE id = 'n1'`
    );
    return rows[0]?.body;
  };
  const held = () => readHeldOf(db, 'notes-scope', 'firstNotes');
  return { db, deps, client, answer, shown, held };
}

async function confirm(db: SqlClient, id: string, table: string) {
  const statements = outdateEarlierAnswers(
    { firstNotes: readNotes },
    { tables: new Set([table]), untouched: new Set() },
    { id, at: AT, repeated: false, topics: null }
  );
  for (const statement of statements) await db.run(statement);
}

test('a first answer that was asked for before a push undoes nothing', async () => {
  const device = await openDevice();
  const asked = await device.held();
  await applyRowImages(device.deps, noteSaying('pushed'), {
    topic: 'user:alice',
    pushSeq: '1',
    checkpoint: '10',
    holdsAllUpTo: '10',
    scopes: [{ scope: 'notes-scope', queryName: 'firstNotes' }],
    rowScopes: new Set(['notes-scope']),
  });

  expect(await device.answer('before', asked)).toBe('stale');
  expect(await device.shown()).toBe('pushed');
  expect(await device.answer('after', await device.held())).toBe('applied');
  expect(await device.shown()).toBe('after');
  await device.db.disconnect();
});

test('a push that arrives after a newer push for an unloaded scope undoes nothing', async () => {
  const device = await openDevice();
  const push = (pushSeq: string, checkpoint: string, body: string) =>
    applyRowImages(device.deps, noteSaying(body), {
      topic: 'user:alice',
      pushSeq,
      checkpoint,
      holdsAllUpTo: checkpoint,
      scopes: [{ scope: 'notes-scope', queryName: 'firstNotes' }],
      rowScopes: new Set(['notes-scope']),
    });

  expect(await push('2', '20', 'newer')).toBe('applied');
  expect(await device.shown()).toBe('newer');
  expect(await push('1', '10', 'older')).toBe('stale');
  expect(await device.shown()).toBe('newer');
  await device.db.disconnect();
});

test('a first answer that was asked for before a write was confirmed undoes nothing', async () => {
  const device = await openDevice();
  const asked = await device.held();
  await device.db.run(
    sql`INSERT INTO first_notes (id, body) VALUES ('n1', 'mine')`
  );
  await confirm(device.db, 'label-write', 'first_labels');
  expect(await device.held()).toEqual(asked);
  await confirm(device.db, 'note-write', 'first_notes');

  expect(await device.answer('before', asked)).toBe('stale');
  expect(await device.shown()).toBe('mine');
  await device.db.disconnect();
});

test('an answer that was asked for before another tab emptied the storage is not kept', async () => {
  const device = await openDevice();
  await device.answer('loaded', await device.held());
  const asked = await device.held();
  await device.db.run(sql`DELETE FROM sync_engine_scope_meta`);

  expect(await device.answer('before', asked)).toBe('stale');
  await device.db.disconnect();
});

test('a device that keeps changing still gets its first answer, and asks once more', () => {
  const entry = createSweepEntry({ name: 'firstNotes', params: {} }, 'scope');
  const again: string[] = [];
  const ctx = { askAgain: (scope: string) => again.push(scope) };
  const held: Held = { checkpoint: null, changedUnloaded: 'write-1' };
  for (const _ of [1, 2, 3, 4]) {
    expect(mustAskAgain(ctx, entry, 'stale', { heldWhenAsked: held })).toBe(
      true
    );
  }
  expect(again).toHaveLength(4);

  expect(mustAskAgain(ctx, entry, 'applied', { heldWhenAsked: held })).toBe(
    false
  );
  expect(again).toHaveLength(5);
});

test('an answer that was asked for before a push undoes nothing when two servers gave out the same checkpoint', async () => {
  const device = await openDevice();
  await device.answer('loaded', await device.held());
  const asked = await device.held();
  await applyRowImages(device.deps, noteSaying('pushed'), {
    topic: 'user:alice',
    pushSeq: '1',
    checkpoint: '99',
    holdsAllUpTo: '99',
    scopes: [{ scope: 'notes-scope', queryName: 'firstNotes' }],
    rowScopes: new Set(['notes-scope']),
  });

  expect(await device.answer('before', asked)).toBe('stale');
  expect(await device.shown()).toBe('pushed');
  await device.db.disconnect();
});

test('a first answer taken without a fence fills in what is missing and undoes nothing', async () => {
  const device = await openDevice();
  const asked = await device.held();
  expect(asked.checkpoint).toBeNull();
  await device.db.run(
    sql`INSERT INTO first_notes (id, body) VALUES ('n1', 'saved here')`
  );
  await confirm(device.db, 'note-write', 'first_notes');
  const answer = (tables: Readonly<Record<string, readonly QueryRow[]>>) =>
    applyFullMerge(device.deps, {
      scopeHash: 'notes-scope',
      queryName: 'firstNotes',
      checkpoint: '99',
      keepHeldRows: true,
      hash: 'unfenced',
      tables,
    });

  expect(
    await answer({
      first_notes: [
        ...noteSaying('before the save').first_notes,
        {
          id: 'n2',
          body: 'theirs',
          created_at: AT,
          updated_at: AT,
          deleted_at: null,
        },
      ],
    })
  ).toBe('applied');

  expect(await device.shown()).toBe('saved here');
  const rows = await device.db.query(
    sql<{ body: string }>`SELECT body FROM first_notes WHERE id = 'n2'`
  );
  expect(rows[0]?.body).toBe('theirs');
  expect((await device.held()).checkpoint).toBe('99');
  await device.db.disconnect();
});

async function savedNoteAndLabel() {
  const device = await openDevice();
  const note = await device.client.mutate(writeNote, {});
  const label = await device.client.mutate(writeLabel, {});
  if (!note.ok || !label.ok) throw new Error('the writes were not saved');
  const atRisk = (id: string) => readAtRisk(device.db, [id], () => false);
  return { ...device, noteWrite: note.mutationId, atRisk };
}

test('an owner list waits only for its own echoes while other readers still check the save', async () => {
  const { db, deps, noteWrite } = await savedNoteAndLabel();
  const query = {
    ...readNotes,
    changesWith: 'owner' as const,
    optimisticRowOwner: (table: string, id: string) =>
      table === 'first_notes' && id === 'n1' ? 'alice' : undefined,
  };
  const queryRegistry = {
    firstNotes: query,
    all: { ...readNotes, name: 'all', changesWith: 'owner' as const },
    unknown: { ...query, name: 'unknown', optimisticRowOwner: () => undefined },
    shared: { ...query, name: 'shared', changesWith: 'followed' as const },
  };
  const onError = (error: unknown) => {
    throw error;
  };
  const runtime = new SubscriptionRuntime({
    db,
    queryRegistry,
    actorId: () => 'alice',
    postQueries: async () => [],
    getMergeDeps: () => deps,
    onError,
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
  });
  const { positions } = runtime.checks;
  const names = [
    { scope: 'mine', name: 'firstNotes' },
    { scope: 'theirs', name: 'firstNotes' },
    { scope: 'all', name: 'all' },
    { scope: 'unknown', name: 'unknown' },
    { scope: 'shared', name: 'shared' },
  ];
  positions.follow(
    new Map(
      names.map(({ scope, name }) => [
        scope,
        {
          name,
          topics: new Set([scope === 'mine' ? 'user:alice' : 'user:bob']),
        },
      ])
    )
  );
  positions.ask(names);
  for (const { scope } of names) positions.confirm(scope, 1_000);
  const fence = await fenceSave(
    {
      options: { db, queryRegistry, mutationRegistry: registry },
      runtime,
      settleEchoes: null,
      refreshTopics: null,
      reportError: onError,
    },
    [noteWrite],
    null
  );
  fence.committed(undefined);
  const waiting = () =>
    names
      .filter(({ scope }) => positions.isBehind(scope))
      .map(({ scope }) => scope);
  expect(waiting()).toEqual(['mine', 'all', 'unknown', 'shared']);
  positions.repay(noteSaying('confirmed'), positions.saves);
  expect(waiting()).toEqual([]);
  runtime.stop();
  await db.disconnect();
});

test('a waiting write still names its table and row after somebody else changed the same row', async () => {
  const { db, deps, noteWrite, atRisk } = await savedNoteAndLabel();

  await applyRowImages(deps, noteSaying('theirs'));

  expect(await atRisk(noteWrite)).toEqual({
    tables: new Set(TABLES),
    rows: { first_notes: ['n1'] },
  });
  await db.disconnect();
});

test('a waiting write does not claim to know its tables after the storage was emptied', async () => {
  const { db, noteWrite, atRisk } = await savedNoteAndLabel();

  await markPendingForCacheReplay(db);

  expect(await atRisk(noteWrite)).toEqual({ tables: null, rows: null });
  await db.disconnect();
});
