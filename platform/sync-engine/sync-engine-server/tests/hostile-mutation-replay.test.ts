import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  forgetSettledReceipts,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import { pruneOperations } from '@platform/sync-engine-server/operation-store';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { DAY_MS, openServerThatForgets } from './known-mutations-fixture';

const START = '2026-12-28T19:00:00.000Z';
const CLOCK_SLACK_MS = 5 * 60_000;
const KEY_LENGTH = 12;

const keyOf = (id: string): string => sha256Hex(id).slice(0, KEY_LENGTH);

const verdictsSchema = z.object({
  verdicts: z.array(z.object({ status: z.string() })),
});

test.each([
  ['fresh nowMs', 0],
  ['1s behind nowMs', -1_000],
  ['24h behind nowMs (fast-path boundary)', -DAY_MS],
  ['+5m clock slack ahead of nowMs', CLOCK_SLACK_MS],
  ['+5m + 1ms ahead of nowMs', CLOCK_SLACK_MS + 1],
  ['+400d ahead of nowMs', 400 * DAY_MS],
])(
  'forged createdAt (%s) cannot replay an applied mutation after its receipt is pruned',
  async (_label, offsetMs) => {
    const server = await openServerThatForgets(START);
    try {
      const original = server.change('counted-1');
      expect(await server.send(original)).toBe('applied');
      expect(server.effects()).toEqual(['counted-1']);

      server.wait(RECEIPT_KEPT_MS + 1);
      await server.forget();
      expect(await server.receipts()).toEqual([]);
      expect((await server.months()).length).toBe(2);

      const forged = {
        ...original,
        createdAt: new Date(server.now() + offsetMs).toISOString(),
      };
      expect(await server.send(forged)).toBe('applied');
      expect(server.effects()).toEqual(['counted-1']);
      expect(await server.receipts()).toEqual([]);
    } finally {
      await server.db.disconnect();
    }
  }
);

test('forged invalid createdAt cannot replay an applied mutation after receipt pruning', async () => {
  const server = await openServerThatForgets(START);
  try {
    const original = server.change('counted-invalid');
    expect(await server.send(original)).toBe('applied');
    server.wait(RECEIPT_KEPT_MS + 1);
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(
      await server.send({ ...original, createdAt: 'not-a-timestamp' })
    ).not.toBe('rejected');
    expect(server.effects()).toEqual(['counted-invalid']);
  } finally {
    await server.db.disconnect();
  }
});

function operationSender(db: SqlClient, now: () => number) {
  let ids = 0;
  const serverOp = defineMutation({
    name: 'serverOp',
    execution: 'server',
    args: z.object({ key: z.string() }),
    result: z.object({ ok: z.boolean() }),
    requiresOnline: true,
    expiresAfterMs: 60 * 60_000,
  });
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([serverOp]),
    executors: {
      serverOp: implementMutation(serverOp, {
        execute: async () => ({ ok: true }),
      }),
    },
    now,
    createId: () => `id-${++ids}`,
  });
  return async (createdAt: string) => {
    const response = await app.request('http://example.test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'op-1',
            name: 'serverOp',
            args: JSON.stringify({ key: 'charge-1' }),
            clientId: 'phone',
            seq: 1,
            createdAt,
            originTraceparent: null,
          },
        ],
      }),
    });
    const parsed = verdictsSchema.parse(await response.json());
    return parsed.verdicts[0]?.status;
  };
}

test('forged createdAt cannot re-accept a server-mode operation after receipt and operation pruning', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  let nowMs = Date.parse(START);
  const send = operationSender(db, () => nowMs);
  try {
    expect(await send(new Date(nowMs).toISOString())).toBe('applied');
    await db.run(sql`
      UPDATE sync_engine_operations
         SET status = ${'succeeded'}, completed_at = ${new Date(nowMs).toISOString()}
       WHERE mutation_id = ${'op-1'}
    `);
    nowMs += RECEIPT_KEPT_MS + 1;
    await forgetSettledReceipts(db, { nowMs, limit: 25 });
    await pruneOperations(db, DAY_MS, nowMs);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM sync_engine_operations`)
    ).toEqual([]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM sync_engine_mutations_applied`
      )
    ).toEqual([]);

    for (const offsetMs of [0, CLOCK_SLACK_MS]) {
      expect(await send(new Date(nowMs + offsetMs).toISOString())).toBe(
        'applied'
      );
    }
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM sync_engine_operations`)
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('a rejected mutation stays rejected with forged createdAt while receipt exists, and is judged anew once pruned', async () => {
  const server = await openServerThatForgets(START);
  try {
    const change = server.change('refused-1');
    server.allow(false);
    expect(await server.send(change)).toBe('rejected');
    expect(server.effects()).toEqual([]);

    server.allow(true);
    server.wait(DAY_MS);
    expect(
      await server.send({
        ...change,
        createdAt: new Date(server.now()).toISOString(),
      })
    ).toBe('rejected');
    expect(server.effects()).toEqual([]);

    server.wait(RECEIPT_KEPT_MS);
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(await server.months()).toEqual([]);
    expect(
      await server.send({
        ...change,
        createdAt: new Date(server.now()).toISOString(),
      })
    ).toBe('applied');
    expect(server.effects()).toEqual(['refused-1']);
  } finally {
    await server.db.disconnect();
  }
});

test('an unaligned substring collision in sync_engine_known_mutations does not block a valid first-time mutation', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const key = keyOf('fresh-1');
    const half = key.slice(KEY_LENGTH / 2);
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone'}, ${`${half}${key}${half}`}, ${now}, ${now}, ${null})
    `);
    const fresh = server.change('fresh-1');
    expect(await server.send(fresh)).toBe('applied');
    expect(server.effects()).toEqual(['fresh-1']);
    expect(await server.receipts()).toEqual(['fresh-1']);
  } finally {
    await server.db.disconnect();
  }
});

function recordingClient(raw: SqlClient, statements: string[]): SqlClient {
  const record = (inner: SqlClient): SqlClient => ({
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => {
      statements.push(q.sql);
      return inner.query(q);
    },
    run: (q) => {
      statements.push(q.sql);
      return inner.run(q);
    },
    transaction: () => {
      throw new Error('unexpected nested mutation transaction');
    },
  });
  return {
    ...record(raw),
    transaction: (fn, mode) => raw.transaction((tx) => fn(record(tx)), mode),
  };
}

function expectSingleClaim(statements: readonly string[]) {
  const knownReads = statements.filter((text) =>
    /SELECT\s+['"]receipt['"]/i.test(text)
  );
  const claims = statements.filter((text) =>
    text.includes('INSERT INTO sync_engine_mutations_applied')
  );
  expect(claims).toHaveLength(1);
  expect(knownReads).toHaveLength(0);
}

test('a valid fresh mutation issues only one receipt-claim statement and zero extra round-trips', async () => {
  const raw = SqlClientImplEmulatesSqlite.open();
  await raw.connect();
  await reconcileSqliteSchema(raw, syncEngineServerSchema);
  const statements: string[] = [];
  let nowMs = Date.parse(START);
  let ids = 0;
  const save = defineMutation({
    name: 'save',
    args: z.object({ ok: z.boolean() }),
    async run() {
      if (nowMs < 0) throw new MutationError('impossible', 'no');
    },
  });
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'phone',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => recordingClient(raw, statements),
    queries: {},
    mutations: mutationRegistry([save]),
    now: () => nowMs,
    createId: () => `id-${++ids}`,
  });
  try {
    const response = await app.request('http://example.test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'one-trip',
            name: 'save',
            args: JSON.stringify({ ok: true }),
            clientId: 'phone',
            seq: 1,
            createdAt: new Date(nowMs).toISOString(),
            originTraceparent: null,
          },
        ],
      }),
    });
    expect(response.status).toBe(200);
    expectSingleClaim(statements);
    nowMs += 1;
  } finally {
    await raw.disconnect();
  }
});
