import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { MANAGED_IMPLICIT_COLUMNS } from '@pkgs/db-schema-root-shared-ts/types';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { openPgClientWithReadLanes } from '@pkgs/sql-client-postgres-server-ts/connect';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryResponse } from '@pkgs/sync-engine-shared-ts/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';

const NOW = '2026-12-18T15:00:00.000Z';

const BATCH_SCHEMA = {
  boot_items: {
    ...MANAGED_IMPLICIT_COLUMNS,
    owner_id: 'text',
    bucket: 'integer',
    score: 'integer',
    enabled: 'boolean',
    payload: 'json',
    happened_at: 'timestamp',
  },
} as const;

const QUERIES = Array.from({ length: 24 }, (_, index) =>
  defineQuery({
    name: `bootQ${index}`,
    ...(index === 23
      ? {
          authorize: async (ctx: QueryCtx) => {
            const rows = await ctx.db.query(
              sql`SELECT id FROM boot_items WHERE owner_id = ${ctx.env.actorId} AND bucket = ${0} LIMIT 1`
            );
            return rows.length > 0;
          },
        }
      : {}),
    async run(ctx) {
      const rows =
        index === 0
          ? await ctx.db.query(sql`
              WITH scoped AS (
                SELECT id, owner_id, bucket, score, enabled, payload, happened_at, created_at, updated_at, deleted_at
                FROM boot_items
                WHERE owner_id = ${ctx.env.actorId} AND bucket = ${0}
              )
              SELECT * FROM scoped ORDER BY happened_at DESC NULLS LAST, id ASC
            `)
          : await ctx.db.query(
              sql`SELECT id, owner_id, bucket, score, enabled, payload, happened_at, created_at, updated_at, deleted_at FROM boot_items WHERE owner_id = ${ctx.env.actorId} AND bucket = ${index} ORDER BY id`
            );
      return { boot_items: rows };
    },
  })
);

const pgServer = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-batch-coalesce-')),
});

afterAll(async () => {
  await pgServer.stop();
});

function countingSqlClient(inner: SqlClient) {
  const statements: string[] = [];
  const db: SqlClient = propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => {
      statements.push(q.sql);
      return inner.query(q);
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  });
  return { db, statements };
}

function buildTestApp(db: SqlClient, withCoalescing: boolean) {
  const time = createHarnessClock({ startMs: Date.parse(NOW) });
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: queryRegistry(QUERIES),
    mutations: mutationRegistry([]),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => 'cp-1',
    ...(withCoalescing ? { batchReadSchema: BATCH_SCHEMA } : {}),
  });
}

function isQueryResponseRecord(value: unknown): value is QueryResponse {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'status' in value &&
    typeof value.status === 'string'
  );
}

async function postBatch(
  app: ReturnType<typeof createSyncApp>,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
    readonly lastHash?: string;
  }[]
): Promise<readonly QueryResponse[]> {
  const res = await app.request('http://test/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  if (
    body === null ||
    typeof body !== 'object' ||
    !('responses' in body) ||
    !Array.isArray(body.responses)
  ) {
    throw new Error('unexpected query response envelope');
  }
  return body.responses.filter(isQueryResponseRecord);
}

async function seedBootItems(db: SqlClient): Promise<void> {
  await db.run(sql`
    CREATE TABLE boot_items (
      id text PRIMARY KEY,
      owner_id text NOT NULL,
      bucket bigint NOT NULL,
      score bigint,
      enabled boolean,
      payload jsonb,
      happened_at timestamptz,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      deleted_at timestamptz
    )
  `);
  await db.run(sql`
    INSERT INTO boot_items (id, owner_id, bucket, score, enabled, payload, happened_at, created_at, updated_at, deleted_at)
    VALUES
      (${'r-1'}, ${'alice'}, ${0}, ${42}, ${true}, ${JSON.stringify({ k: 'v', n: [1, 2] })}, ${'2026-12-18T14:59:59.123456Z'}, ${'2026-12-18T14:00:00.500Z'}, ${'2026-12-18T14:30:00.000Z'}, ${null}),
      (${'r-2'}, ${'alice'}, ${0}, ${1797600000123}, ${false}, ${null}, ${'2026-12-18T15:00:00.999Z'}, ${'2026-12-18T14:00:00.000Z'}, ${'2026-12-18T14:30:00.000Z'}, ${'2026-12-18T14:45:00.250Z'}),
      (${'r-7'}, ${'alice'}, ${7}, ${0}, ${true}, ${JSON.stringify('scalar-json')}, ${null}, ${'2026-12-18T10:00:00.000Z'}, ${'2026-12-18T10:00:00.000Z'}, ${null})
  `);
}

test('Postgres POST /api/query coalesces a 24-query startup batch into <= 6 SQL statements with exact hash and row parity', async () => {
  const opened = await openPgClientWithReadLanes({
    connectionString: pgServer.url,
    dbScope: createPostgresDbScope('public'),
    skipDefaultPublicPin: true,
    connections: 5,
    expectedReads: 24,
  });
  try {
    await seedBootItems(opened.sqlClient);
    const batchItems = QUERIES.map((q) => ({ name: q.name, params: {} }));

    const baselineTracker = countingSqlClient(opened.sqlClient);
    const baselineResponses = await postBatch(
      buildTestApp(baselineTracker.db, false),
      batchItems
    );
    expect(baselineTracker.statements).toHaveLength(25);

    const coalescedTracker = countingSqlClient(opened.sqlClient);
    const coalescedApp = buildTestApp(coalescedTracker.db, true);
    const coalescedResponses = await postBatch(coalescedApp, batchItems);

    expect(coalescedTracker.statements.length).toBeLessThanOrEqual(6);
    expect(coalescedResponses).toEqual(baselineResponses);

    const recheckItems = QUERIES.map((q, index) => {
      const prev = baselineResponses[index];
      const lastHash = prev?.status === 'ok' ? prev.hash : undefined;
      return {
        name: q.name,
        params: {},
        ...(lastHash === undefined ? {} : { lastHash }),
      };
    });
    const recheckResponses = await postBatch(coalescedApp, recheckItems);
    expect(recheckResponses.every((r) => r.status === 'not_modified')).toBe(
      true
    );
  } finally {
    await opened.sqlClient.disconnect();
  }
});
