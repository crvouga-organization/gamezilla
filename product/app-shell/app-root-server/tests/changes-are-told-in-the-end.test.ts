import { afterEach, expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  defineOutboxConsumer,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { RecordSecretStore } from '@platform/secret-store-shared/record-secret-store';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { numberedTransaction } from '@platform/sync-engine-server/numbered-transaction';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createRequestDbMiddleware } from '@product/app-root-server/request-db-middleware';
import { runRoundOver } from '@product/app-root-server/scheduled-outbox-round';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono } from 'hono';
import { openScheduledOutbox, Ping } from './scheduled-outbox-fixture';

const EVERYBODY: readonly Topic[] = ['user:alice', 'user:bob'];
const TOLD = ['user:alice 1', 'user:bob 1'];
const CUT = 'Connection terminated unexpectedly';

const opened: { disconnect: () => Promise<void> }[] = [];

afterEach(async () => {
  for (const db of opened.splice(0)) await db.disconnect();
});

function everybodyListening() {
  const heard: string[] = [];
  const pubsub: PubSub = {
    publish: async (topic, data) => {
      heard.push(`${topic} ${String(Object(data).pushSeq)}`);
    },
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
  return { heard, pubsub };
}

function connectionsTo(db: SqlClient) {
  const lines: string[] = [];
  const open = (): SqlClient => {
    const line = { isCut: false };
    const name = `connection ${String(lines.length + 1)}`;
    lines.push(name);
    const over = <T>(work: () => Promise<T>): Promise<T> =>
      line.isCut ? Promise.reject(new Error(CUT)) : work();
    return {
      connect: async () => undefined,
      disconnect: async () => {
        lines.push(`${name} closed`);
      },
      query: (statement) => over(() => db.query(statement)),
      run: (statement) => over(() => db.run(statement)),
      prepare: (statement) => db.prepare(statement),
      transaction: (work, mode) =>
        over(async () => {
          let raises = false;
          const result = await db.transaction(
            (tx) =>
              work({
                ...tx,
                query: (statement) => {
                  raises ||= statement.text.includes('sync_engine_topic_seq');
                  return tx.query(statement);
                },
              }),
            mode
          );
          if (!raises) return result;
          line.isCut = true;
          throw new Error(CUT);
        }),
    };
  };
  return { lines, open };
}

const changeForEverybody = (db: SqlClient): Promise<unknown> =>
  numberedTransaction(db, async () => undefined, {
    now: () => 1_000,
    changed: () => changesTo(EVERYBODY, ['friends_friendships']),
  });

// regression: a-commit-without-an-answer-was-announced-to-nobody
test('a request whose connection is cut while it saves still tells everybody', async () => {
  const { db } = await openScheduledOutbox();
  opened.push(db);
  const { heard, pubsub } = everybodyListening();
  const { lines, open } = connectionsTo(db);
  const app = new Hono<ApiHonoEnv<AuthContext>>()
    .use(
      '*',
      createRequestDbMiddleware(new RecordSecretStore({}), {
        ...createHarnessAdapters({ seed: 1 }),
        http: { fetch: () => Promise.reject(new Error('unexpected HTTP')) },
        objectStore: new ObjectStoreImplInMemory(),
        authServer: {
          provider: 'idp',
          verifySessionToken: async () => null,
          getUser: async () => null,
          deleteUser: async () => {},
        },
        protection: 'standard',
        skipDatabaseUrlPolicy: true,
        openSqlClient: async () => open(),
        desiredClientConfig: null,
        pubsub,
      })
    )
    .post('/change', async (c) => {
      await changeForEverybody(c.get('sqlClient'));
      return c.text('saved');
    });
  const response = await app.request('/change', { method: 'POST' });
  expect(response.status).toBe(500);
  expect(heard).toEqual(TOLD);
  expect(lines).toEqual([
    'connection 1',
    'connection 2',
    'connection 2 closed',
    'connection 1 closed',
  ]);
});

test('a background round whose connection is cut while it saves still tells everybody', async () => {
  const { db, env, send } = await openScheduledOutbox();
  opened.push(db);
  const { heard, pubsub } = everybodyListening();
  const { lines, open } = connectionsTo(db);
  const consumerRegistry = new OutboxConsumerRegistry();
  consumerRegistry.register(
    defineOutboxConsumer({
      id: 'work',
      on: Ping,
      prepare: (ctx) => changeForEverybody(ctx.db),
      handler: async () => undefined,
    })
  );
  await db.transaction((tx) => send(tx, 'evt-1', 1));
  const now = (): number => env.now().getTime();
  const round = runRoundOver(
    {
      open: async () => {
        const sqlClient = open();
        return {
          sqlClient,
          ping: async () => void (await sqlClient.run(sql`SELECT 1`)),
          close: () => sqlClient.disconnect(),
        };
      },
      dbScope: db.dbScope,
      now,
      backoff: { random: () => 0, wait: async () => undefined },
    },
    {
      clock: { now },
      createId: env.createId,
      consumerRegistry,
      objectStore: new ObjectStoreImplInMemory(),
      pubsub,
    }
  );
  await expect(round).rejects.toThrow(CUT);
  expect(heard).toEqual(TOLD);
  const closed = lines.filter((line) => line.endsWith('closed'));
  expect(closed).toHaveLength(lines.length - closed.length);
});
