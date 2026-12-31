import { afterEach, expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { Topic } from '@platform/pubsub-shared/topic';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const TOPICS: TopicMap = {
  friends_requests: {
    topics: (row) => [
      `user:${String(row['from_id'])}`,
      `user:${String(row['to_id'])}`,
    ],
  },
  spaces_members: {
    topics: (row) => [`space:${String(row['space_id'])}`],
    fallbackTopics: () => ['everybody'],
  },
};

const REQUEST = 'request-of-bob';
const SPACE = 'space-of-carol';
const ACTOR = {
  actorId: 'alice-the-player',
  deviceId: 'alice-phone',
  accountId: 'alice-the-player',
  isAnon: false,
};

const CONTENT = [
  sql`
    CREATE TABLE friends_requests (
      id TEXT PRIMARY KEY, from_id TEXT, to_id TEXT, status TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `,
  sql`
    CREATE TABLE spaces_members (
      id TEXT PRIMARY KEY, space_id TEXT, user_id TEXT,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    )
  `,
  sql`
    INSERT INTO friends_requests (id, from_id, to_id, status)
    VALUES (${REQUEST}, ${'bob'}, ${ACTOR.actorId}, ${'pending'})
  `,
];

const accept = defineMutation({
  name: 'accept',
  args: z.object({ requestId: z.string() }),
  async run({ tx }, { requestId }) {
    await tx.run(
      sql`UPDATE friends_requests SET status = ${'accepted'} WHERE id = ${requestId}`
    );
  },
});
const join = defineMutation({
  name: 'join',
  args: z.object({ spaceId: z.string() }),
  async run({ tx, env }, { spaceId }) {
    await tx.run(sql`
      INSERT INTO spaces_members (id, space_id, user_id)
      VALUES (${`${spaceId}:${env.actorId}`}, ${spaceId}, ${env.actorId})
    `);
  },
});
const refuse = defineMutation({
  name: 'refuse',
  args: z.object({ requestId: z.string() }),
  async run() {
    throw new MutationError('not_granted', 'This change is not allowed.');
  },
});

const opened: SqlClientImplEmulatesSqlite[] = [];

afterEach(async () => {
  for (const db of opened.splice(0)) await db.disconnect();
});

type Notice = {
  readonly topic: Topic;
  readonly tables: unknown;
  readonly pushSeq: unknown;
};

function savingOnce(name: string, args: unknown): Request {
  const save = {
    id: `one-${name}`,
    name,
    args: JSON.stringify(args),
    clientId: 'alice-phone',
    seq: 1,
    createdAt: '2026-09-01T12:00:00.000Z',
    originTraceparent: null,
  };
  return new Request('http://example.test/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ mutations: [save] }),
  });
}

async function openServer() {
  const db = SqlClientImplEmulatesSqlite.open();
  opened.push(db);
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  for (const statement of CONTENT) await db.run(statement);
  const notices: Notice[] = [];
  const line = { isCut: false };
  let ids = 0;
  const app = createSyncApp({
    resolveAuth: async () => ACTOR,
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([accept, join, refuse]),
    topicMap: TOPICS,
    rowImageFanout: true,
    pubsub: {
      publish: async (topic, data) => {
        if (line.isCut) throw new Error('nobody hears this');
        const { tables, pushSeq } = Object(data);
        notices.push({ topic, tables, pushSeq });
      },
      subscribe: () => () => undefined,
      status: () => 'connected',
      onStatus: () => () => undefined,
      close: () => undefined,
    },
    now: () => 1_790_000_000_000,
    createId: () => `id-${String(++ids)}`,
  });
  const save = async (name: string, args: unknown) => {
    const response = await app.request(savingOnce(name, args));
    expect(response.status).toBe(200);
    return notices.splice(0);
  };
  return { save, line };
}

// regression: a-repeated-save-was-announced-to-nobody
test.each([
  ['accept', { requestId: REQUEST }, [`user:${ACTOR.actorId}`, 'user:bob']],
  ['join', { spaceId: SPACE }, [`space:${SPACE}`]],
] as const)(
  'whoever sees what "%s" changed hears of it when the app repeats the save',
  async (name, args, topics) => {
    const { save, line } = await openServer();
    line.isCut = true;
    expect(await save(name, args)).toEqual([]);
    line.isCut = false;
    const again = await save(name, args);
    expect(again.map(({ topic }) => topic).toSorted()).toEqual([...topics]);
    for (const { tables, pushSeq } of again)
      expect({ tables, pushSeq }).toEqual({ tables: undefined, pushSeq: '1' });
    expect(await save(name, args)).toEqual(again);
  }
);

test('a save that arrives once is announced once, with its tables', async () => {
  const { save } = await openServer();
  const notices = await save('accept', { requestId: REQUEST });
  expect(notices.map(({ topic }) => topic).toSorted()).toEqual([
    `user:${ACTOR.actorId}`,
    'user:bob',
  ]);
  for (const { tables, pushSeq } of notices)
    expect({ tables, pushSeq }).toEqual({
      tables: ['friends_requests'],
      pushSeq: '1',
    });
});

test('a refused save is announced to nobody, however often it comes', async () => {
  const { save } = await openServer();
  for (let time = 0; time < 2; time += 1)
    expect(await save('refuse', { requestId: REQUEST })).toEqual([]);
});
