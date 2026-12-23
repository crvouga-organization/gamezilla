import { describe, expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { retryingConflicts } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import type { MutationCtx } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';

const NOW = Date.parse('2026-12-18T00:00:00.000Z');
const NO_WAIT = { wait: () => Promise.resolve(), random: () => 0 };
const SILENT: PubSub = {
  publish: async () => undefined,
  publishBatch: async () => undefined,
  subscribe: () => () => undefined,
  status: () => 'connected',
  onStatus: () => () => undefined,
  close: () => undefined,
};

const args = z.object({ id: z.string() });

function addOne({ tx }: MutationCtx, id: string): Promise<unknown> {
  return tx.run(sql`UPDATE counters SET n = n + 1 WHERE id = ${id}`);
}

const CHANGES = [
  defineMutation({
    name: 'aChangeThatNamesItsLastWrite',
    sealsAtWrite: true,
    args,
    async run(ctx, { id }) {
      await finishWriteWave(ctx.tx, addOne(ctx, id));
    },
  }),
  defineMutation({
    name: 'aChangeThatDoesNotNameItsLastWrite',
    args,
    async run(ctx, { id }) {
      await addOne(ctx, id);
    },
  }),
] as const;

type Change = (typeof CHANGES)[number];

function nextTurn(): Promise<void> {
  return new Promise((done) => {
    setImmediate(done);
  });
}

function refusal(code: string, statement: string): Error {
  return Object.assign(new Error(`${code}: ${statement}`), { code });
}

type Watched = { readonly sent: string[]; transactions: number };

type Connection = {
  readonly tx: SqlClient;
  readonly everythingAnswered: () => Promise<unknown>;
};

function refusingInFlight(
  tx: SqlClient,
  sent: string[],
  refusedAt: number | null
): Connection {
  let aborted = false;
  let answers: Promise<unknown> = Promise.resolve();
  const send = <T>(text: string, execute: () => Promise<T>): Promise<T> => {
    const statement = text.replaceAll(/\s+/g, ' ').trim();
    const isRefused = sent.length === refusedAt;
    sent.push(statement);
    const answer = answers.then(async () => {
      await nextTurn();
      if (aborted) throw refusal('25P02', statement);
      aborted = isRefused;
      if (isRefused) throw refusal('40001', statement);
      return execute();
    });
    answers = answer.catch(() => undefined);
    return answer;
  };
  return {
    tx: propagateRequestMeta(tx, {
      connect: () => tx.connect(),
      disconnect: () => tx.disconnect(),
      prepare: (q) => tx.prepare(q),
      query: (q) => send(q.sql, () => tx.query(q)),
      run: (q) => send(q.sql, () => tx.run(q)),
      transaction: (body, mode) => tx.transaction(body, mode),
    }),
    everythingAnswered: () => answers,
  };
}

function refusingOnce(
  db: SqlClient,
  watched: Watched,
  refusedAt: number | null
): SqlClient {
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    query: (q) => db.query(q),
    run: (q) => db.run(q),
    transaction: (body, mode) =>
      db.transaction(async (tx) => {
        watched.transactions += 1;
        if (watched.transactions > 1) return body(tx);
        const connection = refusingInFlight(tx, watched.sent, refusedAt);
        try {
          return await body(connection.tx);
        } finally {
          await connection.everythingAnswered();
          await nextTurn();
        }
      }, mode),
  };
}

async function openCounter(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(
    sql`CREATE TABLE counters (id TEXT PRIMARY KEY, n INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  await db.run(sql`INSERT INTO counters (id, n) VALUES ('likes', 0)`);
  return db;
}

function upload(change: Change): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id: 'one-like',
          name: change.name,
          args: JSON.stringify({ id: 'likes' }),
          clientId: 'phone',
          seq: 1,
          createdAt: new Date(NOW).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  };
}

async function save(change: Change, refusedAt: number | null, sends = 1) {
  const db = await openCounter();
  const watched: Watched = { sent: [], transactions: 0 };
  const client = refusingOnce(db, watched, refusedAt);
  let ids = 0;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => retryingConflicts(client, NO_WAIT),
    queries: {},
    mutations: mutationRegistry([change]),
    pubsub: SILENT,
    topicMap: { counters: { topics: () => ['user:alice'] } },
    now: () => NOW,
    createId: () => `id-${++ids}`,
    nextCheckpoint: () => '1',
  });
  try {
    const answers: unknown[] = [];
    for (let sent = 0; sent < sends; sent += 1) {
      const response = await app.request(
        'http://test/mutations',
        upload(change)
      );
      answers.push(await response.json());
    }
    const answer = answers.at(-1);
    const counted = await db.query(sql<{ n: number }>`SELECT n FROM counters`);
    return { ...watched, answer, counted };
  } finally {
    await db.disconnect();
  }
}

const APPLIED_ONCE = {
  answer: {
    verdicts: [{ mutationId: 'one-like', status: 'applied' }],
    topicPushSeqs: { 'user:alice': '1' },
  },
  counted: [{ n: 1 }],
};

describe.each(CHANGES.map((change) => [change.name, change] as const))(
  '%s',
  async (_name, change) => {
    const { sent, ...undisturbed } = await save(change, null);

    test('is saved in one transaction when nothing is refused', () => {
      expect(undisturbed).toMatchObject({ ...APPLIED_ONCE, transactions: 1 });
      expect(sent.length).toBeGreaterThan(2);
    });

    test('is applied once and answered as a repeat when it is sent again', async () => {
      expect(undisturbed.answer).not.toHaveProperty('repeated');
      const { answer, counted } = await save(change, null, 2);
      expect(answer).toMatchObject({
        verdicts: APPLIED_ONCE.answer.verdicts,
        repeated: true,
      });
      expect(answer).not.toHaveProperty('topicPushSeqs');
      expect(counted).toEqual(APPLIED_ONCE.counted);
    });

    test.each(sent.map((statement, at) => [at + 1, statement, at] as const))(
      'is applied once, and no error is left without a handler, when Postgres refuses statement %d: %s',
      async (_number, statement, at) => {
        const { sent: again, ...saved } = await save(change, at);
        expect(again[at]).toBe(statement);
        expect(saved).toMatchObject({ ...APPLIED_ONCE, transactions: 2 });
      }
    );
  }
);
