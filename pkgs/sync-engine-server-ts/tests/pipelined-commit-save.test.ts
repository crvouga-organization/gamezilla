import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import { retryingConflicts } from '@pkgs/sql-client-root-shared-ts/conflict-retry';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';

const NOW = Date.parse('2026-12-18T00:00:00.000Z');
const RECORD = 'INSERT INTO sync_engine_observability_events';
const TOPIC_SEQ = 'INSERT INTO sync_engine_topic_seq';
const NO_WAIT_BACKOFF = {
  wait: () => Promise.resolve(),
  random: () => 0,
};

const saveItem = defineMutation({
  name: 'saveItem',
  args: z.object({ id: z.string() }),
  async run(ctx, args) {
    await ctx.tx.run(sql`INSERT INTO items (id) VALUES (${args.id})`);
  },
});

function stubPubSub(): PubSub {
  return {
    publish: () => Promise.resolve(undefined),
    publishBatch: () => Promise.resolve(undefined),
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

async function openDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await db.run(
    sql`CREATE TABLE items (id TEXT PRIMARY KEY, created_at TEXT, updated_at TEXT, deleted_at TEXT)`
  );
  return db;
}

type TrackerState = {
  readonly sent: { readonly text: string; readonly wave: number }[];
  answered: number;
  conflictRemaining: boolean;
  readonly conflictOnceOn: string | undefined;
};

function trackTransaction(tx: SqlClient, state: TrackerState): SqlClient {
  let aborted = false;
  let commitWave: number | undefined;
  let order: Promise<unknown> = Promise.resolve();

  const send = <T>(text: string, exec: () => Promise<T>): Promise<T> => {
    const wave = state.answered + 1;
    const normalized = text.replace(/\s+/g, ' ').trim();
    state.sent.push({ text: normalized, wave });
    const answer = order.then(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      state.answered = Math.max(state.answered, wave);
      if (aborted) throw new Error('current transaction is aborted');
      if (
        state.conflictRemaining &&
        state.conflictOnceOn !== undefined &&
        normalized.includes(state.conflictOnceOn)
      ) {
        state.conflictRemaining = false;
        aborted = true;
        throw Object.assign(new Error('could not serialize access'), {
          code: '40001',
        });
      }
      return exec();
    });
    order = answer.catch(() => undefined);
    return answer;
  };

  const wrapped: SqlClient = propagateRequestMeta(tx, {
    connect: () => tx.connect(),
    disconnect: () => tx.disconnect(),
    prepare: (q) => tx.prepare(q),
    query: (q) => send(q.sql, () => tx.query(q)),
    run: (q) => send(q.sql, () => tx.run(q)),
    transaction: (body, mode) => tx.transaction(body, mode),
  });

  attachPipelinedCommit(wrapped, () => {
    if (commitWave !== undefined) return;
    commitWave = state.answered + 1;
    state.sent.push({ text: 'COMMIT', wave: commitWave });
  });

  return wrapped;
}

function pipelinedCommitDatabase(
  inner: SqlClient,
  options: { readonly conflictOnceOn?: string } = {}
) {
  const state: TrackerState = {
    sent: [],
    answered: 0,
    conflictRemaining: options.conflictOnceOn !== undefined,
    conflictOnceOn: options.conflictOnceOn,
  };

  const client: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    transaction: async (body, mode) => {
      const before = state.sent.filter((s) => s.text === 'COMMIT').length;
      return inner.transaction(async (tx) => {
        const result = await body(trackTransaction(tx, state));
        const after = state.sent.filter((s) => s.text === 'COMMIT').length;
        if (after === before) {
          state.sent.push({ text: 'COMMIT', wave: state.answered + 1 });
        }
        return result;
      }, mode);
    },
  };

  const waveOf = (fragment: string) =>
    state.sent.filter((s) => s.text.startsWith(fragment)).map((s) => s.wave);

  return { client, waveOf };
}

function saveRequest(id: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id,
          name: saveItem.name,
          args: JSON.stringify({ id: `item-${id}` }),
          clientId: 'phone',
          seq: 1,
          createdAt: new Date(NOW).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  };
}

test('POST /mutations pipelines COMMIT in the same wave as observability log and topic sequence allocation', async () => {
  const raw = await openDb();
  try {
    const tracked = pipelinedCommitDatabase(raw);
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: () =>
        Promise.resolve({
          actorId: 'alice',
          deviceId: 'phone',
          accountId: 'alice',
          isAnon: false,
        }),
      getSql: () => retryingConflicts(tracked.client, NO_WAIT_BACKOFF),
      queries: {},
      mutations: mutationRegistry([saveItem]),
      pubsub: stubPubSub(),
      topicMap: {
        items: {
          topics: () => ['user:alice'],
          fallbackTopics: () => ['user:alice'],
        },
      },
      now: () => NOW,
      createId: () => `id-${++ids}`,
      nextCheckpoint: () => '1',
    });

    const response = await app.request(
      'http://test/mutations',
      saveRequest('m-1')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'm-1', status: 'applied' }],
      topicPushSeqs: { 'user:alice': '1' },
    });

    const recordWaves = tracked.waveOf(RECORD);
    const topicWaves = tracked.waveOf(TOPIC_SEQ);
    const commitWaves = tracked.waveOf('COMMIT');
    expect(recordWaves).toHaveLength(1);
    expect(topicWaves).toEqual(recordWaves);
    expect(commitWaves).toEqual(recordWaves);
  } finally {
    await raw.disconnect();
  }
});

test('POST /mutations pipelines COMMIT with observability log even without pubsub', async () => {
  const raw = await openDb();
  try {
    const tracked = pipelinedCommitDatabase(raw);
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: () =>
        Promise.resolve({
          actorId: 'alice',
          deviceId: 'phone',
          accountId: 'alice',
          isAnon: false,
        }),
      getSql: () => retryingConflicts(tracked.client, NO_WAIT_BACKOFF),
      queries: {},
      mutations: mutationRegistry([saveItem]),
      now: () => NOW,
      createId: () => `id-${++ids}`,
      nextCheckpoint: () => '1',
    });

    const response = await app.request(
      'http://test/mutations',
      saveRequest('m-2')
    );
    expect(response.status).toBe(200);
    expect(tracked.waveOf('COMMIT')).toEqual(tracked.waveOf(RECORD));
  } finally {
    await raw.disconnect();
  }
});

test('POST /mutations retries cleanly when a final-wave topic sequence write conflicts before pipelined COMMIT', async () => {
  const raw = await openDb();
  try {
    const tracked = pipelinedCommitDatabase(raw, {
      conflictOnceOn: TOPIC_SEQ,
    });
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: () =>
        Promise.resolve({
          actorId: 'alice',
          deviceId: 'phone',
          accountId: 'alice',
          isAnon: false,
        }),
      getSql: () => retryingConflicts(tracked.client, NO_WAIT_BACKOFF),
      queries: {},
      mutations: mutationRegistry([saveItem]),
      pubsub: stubPubSub(),
      topicMap: {
        items: {
          topics: () => ['user:alice'],
          fallbackTopics: () => ['user:alice'],
        },
      },
      now: () => NOW,
      createId: () => `id-${++ids}`,
      nextCheckpoint: () => '1',
    });

    const response = await app.request(
      'http://test/mutations',
      saveRequest('m-retry')
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'm-retry', status: 'applied' }],
      topicPushSeqs: { 'user:alice': '1' },
    });
    expect(tracked.waveOf(TOPIC_SEQ)).toHaveLength(2);
    expect(
      await raw.query(sql<{ n: number }>`SELECT COUNT(*) AS n FROM items`)
    ).toEqual([{ n: 1 }]);
  } finally {
    await raw.disconnect();
  }
});
