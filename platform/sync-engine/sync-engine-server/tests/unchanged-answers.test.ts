import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import type { SyncAppAuth } from '@platform/sync-engine-server/sync-app-auth';
import { STAMP_MAX_AGE_MS } from '@platform/sync-engine-server/unchanged-answers';
import { markBefore } from '@platform/sync-engine-shared/bookmark';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import { finishWriteWave } from '@platform/sync-engine-shared/predicted-write';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { readQueryResponses } from './result-query-fixture';

const START_MS = Date.UTC(2026, 0, 1);

const myNotes = defineQuery({
  name: 'myNotes',
  changesWith: 'owner',
  params: z.object({ folder: z.string().optional() }),
  run: async ({ db, env }) => ({
    notes: await db.query(
      sql`SELECT * FROM notes WHERE owner_id = ${env.actorId} ORDER BY id`
    ),
  }),
});

const myFolders = defineQuery({
  name: 'myFolders',
  changesWith: 'owner',
  run: async ({ db, env }) => ({
    folders: await db.query(
      sql`SELECT * FROM folders WHERE owner_id = ${env.actorId} ORDER BY id`
    ),
  }),
});

const recentNotes = defineQuery({
  name: 'recentNotes',
  changesWith: 'owner',
  bookmark: {
    next: ({ notes = [] }, isWhole) =>
      isWhole ? markBefore({ settled: notes, keep: 1 }) : null,
    open: async () => [],
  },
  run: async ({ db, env, bookmark }) => ({
    notes: await db.query(
      sql`SELECT * FROM notes
        WHERE owner_id = ${env.actorId} AND created_at >= ${bookmark?.mark ?? ''}
        ORDER BY id`
    ),
  }),
});

const everyNote = defineQuery({
  name: 'everyNote',
  run: async ({ db }) => ({
    notes: await db.query(sql`SELECT * FROM notes ORDER BY id`),
  }),
});

const writeNote = defineMutation({
  name: 'writeNote',
  args: z.object({ id: z.string() }),
  async run({ env, tx }, { id }) {
    await tx.run(
      sql`INSERT INTO notes (id, owner_id) VALUES (${id}, ${env.actorId})`
    );
  },
});

const writeNoteFor = defineMutation({
  name: 'writeNoteFor',
  sealsAtWrite: true,
  args: z.object({ id: z.string(), ownerId: z.string() }),
  async run({ tx }, { id, ownerId }) {
    await finishWriteWave(
      tx,
      tx.run(sql`INSERT INTO notes (id, owner_id) VALUES (${id}, ${ownerId})`)
    );
  },
});

const silentPubSub = {
  publish: async () => undefined,
  subscribe: () => () => undefined,
  status: () => 'connected' as const,
  onStatus: () => () => undefined,
  close: () => undefined,
};

const ALICE: SyncAppAuth = {
  actorId: 'alice',
  deviceId: 'phone',
  accountId: 'alice',
  isAnon: false,
};
const BOB: SyncAppAuth = { ...ALICE, actorId: 'bob', accountId: 'bob' };

type Ask = Readonly<Record<string, unknown>> & { readonly name: string };

type SyncTestApp = ReturnType<typeof createSyncApp>;

type ServerState = {
  readonly inner: SqlClient;
  readonly statements: string[];
  auth: SyncAppAuth;
  nowMs: number;
  hinted: boolean;
  failNumbers: boolean;
};

type World = ServerState & { app: SyncTestApp };

async function openWorld(queries?: readonly QueryDef<unknown>[]) {
  const inner = SqlClientImplEmulatesSqlite.open();
  await inner.connect();
  await reconcileSqliteSchema(inner, syncEngineServerSchema);
  for (const table of [sql`notes`, sql`folders`])
    await inner.run(
      sql`CREATE TABLE ${table} (id TEXT PRIMARY KEY, owner_id TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
    );
  const state: ServerState = {
    inner,
    statements: [],
    auth: ALICE,
    nowMs: START_MS,
    hinted: false,
    failNumbers: false,
  };
  const world: World = Object.assign(state, { app: openApp(state, queries) });
  return world;
}

function recordingDb(world: ServerState): SqlClient {
  const { inner } = world;
  return {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (query) => inner.prepare(query),
    run: (query) => inner.run(query),
    transaction: (body, mode) => inner.transaction(body, mode),
    query: <T extends Record<string, unknown>>(query: Sql<T>) => {
      world.statements.push(query.sql);
      if (world.failNumbers && query.sql.includes('sync_engine_topic_seq'))
        return Promise.reject(new Error('no change numbers'));
      return inner.query(query);
    },
  };
}

function openApp(
  world: ServerState,
  queries: readonly QueryDef<unknown>[] = [myNotes, myFolders, everyNote]
) {
  let issued = 0;
  const nextId = () => `id-${String(++issued)}`;
  const db = recordingDb(world);
  return createSyncApp({
    resolveAuth: async () => world.auth,
    resolveAuthHint: () => (world.hinted ? world.auth : undefined),
    getSql: () => db,
    queries: queryRegistry(queries),
    mutations: mutationRegistry([writeNote, writeNoteFor]),
    now: () => world.nowMs,
    createId: nextId,
    nextCheckpoint: nextId,
    pubsub: silentPubSub,
    topicMap: {
      notes: {
        topics: (row, { actorId }) => [
          ownerTopic(String(row['owner_id'] ?? actorId)),
        ],
      },
      folders: { topics: (row) => [ownerTopic(String(row['owner_id']))] },
    },
  });
}

async function post(world: World, path: string, body: unknown) {
  const response = await world.app.request(`http://test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response;
}

async function ask(
  world: World,
  ...queries: readonly Ask[]
): Promise<readonly QueryResponse[]> {
  world.statements.length = 0;
  return readQueryResponses(
    await post(world, '/query', {
      queries: queries.map((query) => ({ params: {}, ...query })),
    })
  );
}

function save(world: World, name: string, args: unknown) {
  return post(world, '/mutations', {
    mutations: [
      {
        id: `save-${name}`,
        name,
        args: JSON.stringify(args),
        clientId: 'client',
        seq: 1,
        createdAt: new Date(START_MS).toISOString(),
        originTraceparent: null,
      },
    ],
  });
}

function heldFrom(name: string, response: QueryResponse | undefined): Ask {
  if (response?.status !== 'ok' || !('tables' in response))
    throw new Error(`expected a full answer to ${name}`);
  const { hash, stamp } = response;
  expect(stamp).toBeString();
  return { name, lastHash: hash, stamp };
}

async function open(world: World, name = 'myNotes') {
  const [answer] = await ask(world, { name, stamp: '' });
  return heldFrom(name, answer);
}

function announce(world: World, owner: string, tables?: readonly string[]) {
  return announceTo(world, ownerTopic(owner), tables);
}

function announceTo(world: World, topic: Topic, tables?: readonly string[]) {
  return notifyChannels({
    pubsub: silentPubSub,
    sql: world.inner,
    topics: [topic],
    ...(tables === undefined ? {} : { tables }),
    now: () => world.nowMs,
  });
}

const readsOf = ({ statements }: World, table: string) =>
  statements.filter((statement) => statement.includes(`FROM ${table}`)).length;

test.each([false, true])(
  'a reopen with nothing new costs one read for every query (known sign-in: %p)',
  async (known) => {
    const world = await openWorld();
    world.hinted = known;
    const notes = await open(world);
    const folders = await open(world, 'myFolders');
    const answers = await ask(world, notes, folders);
    expect(answers.map(({ status }) => status)).toEqual([
      'not_modified',
      'not_modified',
    ]);
    expect(world.statements).toHaveLength(1);
    expect(readsOf(world, 'sync_engine_topic_seq')).toBe(1);
  }
);

test('a saved change is read again, and only by the queries that read its table', async () => {
  const world = await openWorld();
  const notes = await open(world);
  const folders = await open(world, 'myFolders');
  await save(world, 'writeNote', { id: 'n-1' });
  const [changed, unchanged] = await ask(world, notes, folders);
  expect(changed).toMatchObject({
    status: 'ok',
    tables: { notes: [{ id: 'n-1' }] },
  });
  expect(unchanged?.status).toBe('not_modified');
  expect([readsOf(world, 'notes'), readsOf(world, 'folders')]).toEqual([1, 0]);
  const [settled] = await ask(world, heldFrom('myNotes', changed));
  expect(settled?.status).toBe('not_modified');
  expect(readsOf(world, 'notes')).toBe(0);
});

test('an announced change that alters nothing renews the stamp', async () => {
  const world = await openWorld();
  const held = await open(world);
  await announce(world, 'alice', ['notes']);
  const [same] = await ask(world, held);
  if (same?.status !== 'not_modified') throw new Error('expected no change');
  expect(same.stamp).toBeString();
  expect(readsOf(world, 'notes')).toBe(1);
  await ask(world, { ...held, stamp: same.stamp });
  expect(readsOf(world, 'notes')).toBe(0);
});

test('a change that names no table is read again by every query', async () => {
  const world = await openWorld();
  const held = await open(world);
  await announce(world, 'alice');
  await ask(world, held);
  expect(readsOf(world, 'notes')).toBe(1);
});

test("someone else's change is not read again", async () => {
  const world = await openWorld();
  const held = await open(world);
  await announce(world, 'bob', ['notes']);
  await ask(world, held);
  expect(readsOf(world, 'notes')).toBe(0);
});

test.each([
  ['is a day short of its age limit', STAMP_MAX_AGE_MS - 1, 0],
  ['reached its age limit', STAMP_MAX_AGE_MS, 1],
  ['comes from the future', -1, 1],
])('a stamp that %s', async (_case, passedMs, reads) => {
  const world = await openWorld();
  const held = await open(world);
  world.nowMs += passedMs;
  await ask(world, held);
  expect(readsOf(world, 'notes')).toBe(reads);
});

test.each([
  ['another person', { actorId: 'bob', accountId: 'bob' }, {}],
  ['another device', { deviceId: 'tablet' }, {}],
  ['another question', {}, { params: { folder: 'work' } }],
  ['another answer', {}, { lastHash: 'other' }],
  ['no held answer', {}, { lastHash: undefined }],
  ['a made-up stamp', {}, { stamp: 'nonsense' }],
  ['entries named by a bookmark', {}, { bookmark: '0@mark entry' }],
])('a stamp does not vouch for %s', async (_case, person, question) => {
  const world = await openWorld();
  const held = await open(world);
  world.auth = { ...ALICE, ...person };
  await ask(world, { ...held, ...question });
  expect(readsOf(world, 'notes')).toBe(1);
});

test('a release that changes what a query reads ignores older stamps', async () => {
  const world = await openWorld();
  const held = await open(world);
  const rewritten = defineQuery({
    name: 'myNotes',
    changesWith: 'owner',
    run: async ({ db, env }) => ({
      notes: await db.query(
        sql`SELECT * FROM notes WHERE owner_id = ${env.actorId} ORDER BY id DESC`
      ),
    }),
  });
  world.app = openApp(world, [rewritten]);
  await ask(world, held);
  expect(readsOf(world, 'notes')).toBe(1);
});

test('a person who lost access is refused although nothing changed', async () => {
  let allowed = true;
  const guarded = defineQuery({
    ...myNotes,
    authorize: async () => allowed,
  });
  const world = await openWorld([guarded]);
  const held = await open(world);
  expect((await ask(world, held))[0]?.status).toBe('not_modified');
  allowed = false;
  expect((await ask(world, held))[0]?.status).toBe('denied');
});

test('the query still answers when the change numbers cannot be read', async () => {
  const world = await openWorld();
  const held = await open(world);
  world.failNumbers = true;
  const [answer] = await ask(world, held);
  expect(answer).toEqual({ status: 'not_modified' });
  expect(readsOf(world, 'notes')).toBe(1);
});

test('a first open and a query that depends on others carry no stamp', async () => {
  const world = await openWorld();
  const answers = await ask(
    world,
    { name: 'myNotes' },
    { name: 'everyNote', stamp: '' }
  );
  for (const answer of answers) {
    expect(answer.status).toBe('ok');
    expect(answer).not.toHaveProperty('stamp');
  }
  expect(readsOf(world, 'sync_engine_topic_seq')).toBe(0);
});

test('a row saved early for someone else is announced to that person', async () => {
  const world = await openWorld();
  world.auth = BOB;
  const held = await open(world);
  world.auth = ALICE;
  await save(world, 'writeNoteFor', { id: 'n-1', ownerId: 'bob' });
  world.auth = BOB;
  expect((await ask(world, held))[0]).toMatchObject({
    status: 'ok',
    tables: { notes: [{ id: 'n-1' }] },
  });
});

test('a query that looks further once it found something hears of changes there, also as the first one of a new server', async () => {
  const world = await openWorld([
    defineQuery({
      name: 'myNotes',
      changesWith: 'owner',
      run: async ({ db, env }) => {
        const notes = await db.query(
          sql`SELECT * FROM notes WHERE owner_id = ${env.actorId} ORDER BY id`
        );
        const folders =
          notes.length === 0
            ? []
            : await db.query(
                sql`SELECT * FROM folders WHERE owner_id = ${env.actorId} ORDER BY id`
              );
        return { notes, folders };
      },
    }),
  ]);
  await save(world, 'writeNote', { id: 'n-1' });
  const held = await open(world);
  expect((await ask(world, held))[0]?.status).toBe('not_modified');
  await world.inner.run(
    sql`INSERT INTO folders (id, owner_id) VALUES ('f-1', 'alice')`
  );
  await announce(world, 'alice', ['folders']);
  expect((await ask(world, held))[0]).toMatchObject({
    status: 'ok',
    tables: { folders: [{ id: 'f-1' }] },
  });
});

test('a list that shows what others made is read again once the number it names moved, and not for any other change of theirs', async () => {
  const world = await openWorld([
    defineQuery({
      name: 'myNotes',
      changesWith: 'owner',
      changesAlsoWith: ['system:authors-left'],
      run: async ({ db }) => ({
        notes: await db.query(sql`SELECT * FROM notes ORDER BY id`),
      }),
    }),
  ]);
  const held = await open(world);
  await world.inner.run(
    sql`INSERT INTO notes (id, owner_id) VALUES ('n-1', 'bob')`
  );
  await announce(world, 'bob', ['notes']);
  expect((await ask(world, held))[0]?.status).toBe('not_modified');
  await announceTo(world, 'system:authors-left', ['notes']);
  expect((await ask(world, held))[0]).toMatchObject({
    status: 'ok',
    tables: { notes: [{ id: 'n-1' }] },
  });
});

test('a list asked for from a bookmark is read again only when something changed', async () => {
  const world = await openWorld([recentNotes]);
  const name = 'recentNotes';
  await save(world, 'writeNote', { id: 'first' });
  const [full] = await ask(world, { name, stamp: '', bookmark: '' });
  const bookmark =
    full !== undefined && 'bookmark' in full ? full.bookmark : undefined;
  expect(bookmark).toBeString();
  const first = { ...heldFrom(name, full), bookmark };
  const [since] = await ask(world, first);
  expect(since).toMatchObject({ status: 'not_modified' });
  expect(readsOf(world, 'notes')).toBe(1);
  const held = { ...first, ...since };

  expect(await ask(world, held)).toEqual([{ status: 'not_modified' }]);
  expect(readsOf(world, 'notes')).toBe(0);

  world.nowMs += 60_000;
  await save(world, 'writeNoteFor', { id: 'second', ownerId: 'alice' });
  const [changed] = await ask(world, held);
  expect(changed).toMatchObject({
    status: 'ok',
    tables: { notes: [{ id: 'first' }, { id: 'second' }] },
  });
});

const bookmarkOf = (answer: QueryResponse | undefined) =>
  answer !== undefined && 'bookmark' in answer ? answer.bookmark : undefined;

test.each([
  ['lists with a stamp', { stamp: '' }],
  ['lists without one', {}],
])(
  'changes behind the bookmarks are counted once for %s',
  async (_case, held) => {
    const world = await openWorld([
      recentNotes,
      defineQuery({ ...recentNotes, name: 'latestNotes' }),
    ]);
    await save(world, 'writeNote', { id: 'first' });
    const names = ['recentNotes', 'latestNotes'];
    const full = await ask(
      world,
      ...names.map((name) => ({ name, bookmark: '' }))
    );
    expect(readsOf(world, 'sync_engine_topic_seq')).toBe(0);
    const bookmarks = full.map(bookmarkOf);
    expect(bookmarks).toEqual(names.map(() => expect.stringMatching(/^0@/)));

    await ask(
      world,
      ...names.map((name, at) => ({ ...held, name, bookmark: bookmarks[at] }))
    );
    expect(readsOf(world, 'sync_engine_topic_seq')).toBe(1);
  }
);

test('an app that knows no bookmarks gets the whole list without one', async () => {
  const world = await openWorld([recentNotes]);
  await save(world, 'writeNote', { id: 'first' });
  const [answer] = await ask(world, { name: 'recentNotes' });
  expect(answer).toMatchObject({ tables: { notes: [{ id: 'first' }] } });
  expect(bookmarkOf(answer)).toBeUndefined();
  expect(readsOf(world, 'sync_engine_topic_seq')).toBe(0);
});
