import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '@libs/app-root-server-ts/create-server';
import { openRequestDb } from '@libs/app-root-server-ts/open-request-db-postgres';
import type { ServerEnv } from '@libs/app-root-shared-ts/server-env';
import { appPostgresDbScope } from '@libs/db-shared-ts/scope';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { APP_AUTH_PROVIDER } from '@libs/runtime-server-ts/app-auth-provider';
import { appSubServers } from '@libs/runtime-server-ts/app-sub-servers';
import { productServerApp } from '@libs/runtime-server-ts/app-sub-servers-core';
import { migrateHarnessPostgres } from '@libs/runtime-server-ts/migrate-harness-postgres';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { composeSubServers } from '@libs/sub-shared-ts/compose-server';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { freePostgresPort } from '@pkgs/postgres-emulates-server-ts/free-port';
import { startEmulatesPostgres } from '@pkgs/postgres-emulates-server-ts/start';
import { createRecordSecretStore } from '@pkgs/secret-store-shared-ts/record-secret-store';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { isResultQuery } from '@pkgs/sync-engine-shared-ts/queries-types';
import { topicRowId } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { noRooms } from './mounted-api.fixture';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseQueryResponseBody(value: unknown): {
  readonly responses: readonly Record<string, unknown>[];
} {
  if (!isRecord(value) || !Array.isArray(value['responses'])) {
    throw new Error('expected { responses: [...] }');
  }
  const responses: Record<string, unknown>[] = [];
  for (const item of value['responses']) {
    if (!isRecord(item)) throw new Error('expected response record');
    responses.push(item);
  }
  return { responses };
}

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';
const SIGNED_IN_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
const IDP_USER_ID = '55555555-5555-4555-8555-555555555555';
const SYNTHETIC_ACCOUNT_ID = '66666666-6666-4666-8666-666666666666';
const SYNTHETIC_IDP_USER_ID = '77777777-7777-4777-8777-777777777777';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_DEVICE_ID = '88888888-8888-4888-8888-888888888888';
const AUTH_SECRET = 'a'.repeat(48);
const SESSION_TOKEN = 'signed-in-coalesce-token-1234567890';
const SYNTHETIC_SESSION_TOKEN = 'synthetic-coalesce-token-1234567890';
const SPACE_ID = 'space-coalesce-1';
const NOW_ISO = '2026-12-18T12:34:56.789Z';
const EXPIRES_ISO = '2026-12-25T12:34:56.789Z';

const pg = await startEmulatesPostgres({
  port: await freePostgresPort(),
  dataDir: mkdtempSync(join(tmpdir(), 'pg-query-coalesce-')),
});

afterAll(async () => {
  await pg.stop();
});

async function seedSpaceAndPuzzleContent(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, created_at, updated_at, title, host_id, host_account_id, host_member_id, visibility, deleted_at)
    VALUES (${SPACE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'Coalesce Room'}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${'public'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (id, created_at, updated_at, match_id, white_id, black_id, outcome, deleted_at)
    VALUES (${'cg-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'m-1'}, ${SIGNED_IN_ID}, ${OTHER_USER_ID}, ${'white'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, created_at, updated_at, owner_id, game_id, deleted_at)
    VALUES (${'cp-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'cg-1'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_documents (id, created_at, updated_at, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, deleted_at)
    VALUES (${'doc-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${'draft-own-1'}, ${'rev-own-1'}, ${1}, ${'published'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts (id, created_at, updated_at, document_id, owner_id, title, description, difficulty, definition, conflicted, validation_status, deleted_at)
    VALUES (${'draft-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-own-1'}, ${SIGNED_IN_ID}, ${'Own Puzzle'}, ${''}, ${'easy'}, ${'{}'}, ${false}, ${'valid'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, created_at, updated_at, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
    VALUES (${'rev-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-own-1'}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${1}, ${'Own Puzzle'}, ${''}, ${'easy'}, ${'{}'}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, created_at, updated_at, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, deleted_at)
    VALUES (${'doc-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'chess'}, ${'puzzle'}, ${'rev-own-1'}, ${1}, ${'published'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (id, created_at, updated_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, deleted_at)
    VALUES (${'att-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'doc-own-1'}, ${'rev-own-1'}, ${'chess'}, ${'ordinary'}, ${null}, ${'pos-own-1'}, ${1}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_positions (id, created_at, updated_at, owner_id, attempt_id, parent_id, history, conflicted, deleted_at)
    VALUES (${'pos-own-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'att-own-1'}, ${null}, ${'{}'}, ${false}, ${null})
  `);
}

async function seedSharedTopics(db: SqlClient): Promise<void> {
  const sharedTopics = new Set<string>();
  for (const def of Object.values(APP.queries)) {
    if (!isResultQuery(def) && def.sharedCacheTopic !== undefined) {
      sharedTopics.add(def.sharedCacheTopic);
    }
  }
  for (const topic of sharedTopics) {
    await db.run(sql`
      INSERT INTO sync_engine_topic_seq (id, created_at, updated_at, n, deleted_at)
      VALUES (${topicRowId(topic)}, ${NOW_ISO}, ${NOW_ISO}, ${1}, ${null})
      ON CONFLICT (id) DO NOTHING
    `);
  }
  await db.run(sql`
    INSERT INTO chess_puzzle_profiles (id, created_at, updated_at, owner_id, rating, rating_deviation, volatility_micros, last_interaction_at, deleted_at)
    VALUES (${'pp-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${1525}, ${120}, ${60000}, ${NOW_ISO}, ${null})
  `);
  await seedSpaceAndPuzzleContent(db);
}

async function seedSpaceAndPuzzleContent(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, created_at, updated_at, title, host_id, host_account_id, host_member_id, visibility, deleted_at)
    VALUES (${'space-coalesce-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'Coalesce Space'}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${SIGNED_IN_ID}, ${'private'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, created_at, updated_at, space_id, user_id, joined, deleted_at)
    VALUES (${`space-coalesce-1:${SIGNED_IN_ID}`}, ${NOW_ISO}, ${NOW_ISO}, ${'space-coalesce-1'}, ${SIGNED_IN_ID}, ${true}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_documents (id, created_at, updated_at, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, deleted_at)
    VALUES (${'doc-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${'draft-c-1'}, ${'rev-c-1'}, ${1}, ${'published'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_drafts (id, created_at, updated_at, document_id, owner_id, parent_id, title, description, difficulty, definition, conflicted, validation_status, validation_issues, validation_solution, deleted_at)
    VALUES (${'draft-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-c-1'}, ${ACTOR_ID}, ${null}, ${'Draft 1'}, ${''}, ${'easy'}, ${'{}'}, ${false}, ${'valid'}, ${'[]'}, ${'{}'}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_revisions (id, created_at, updated_at, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, deleted_at)
    VALUES (${'rev-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${'doc-c-1'}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${1}, ${'Rev 1'}, ${''}, ${'easy'}, ${'{}'}, ${1}, ${null}),
           (${'bundled:numberlink:pack-1:1'}, ${NOW_ISO}, ${NOW_ISO}, ${'bundled:numberlink:pack-1'}, ${'bundled'}, ${'numberlink'}, ${'pack'}, ${1}, ${'Pack 1'}, ${''}, ${'easy'}, ${'{"items":[]}'}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_publications (id, created_at, updated_at, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, deleted_at)
    VALUES (${'doc-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'numberlink'}, ${'puzzle'}, ${'rev-c-1'}, ${1}, ${'published'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_attempts (id, created_at, updated_at, owner_id, puzzle_id, source_id, game_id, mode, pack_revision_id, current_position_id, activity_order, rules_version, deleted_at)
    VALUES (${'att-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'doc-c-1'}, ${'rev-c-1'}, ${'numberlink'}, ${'ordinary'}, ${'bundled:numberlink:pack-1:1'}, ${'pos-c-1'}, ${1}, ${1}, ${null})
  `);
  await db.run(sql`
    INSERT INTO puzzle_content_positions (id, created_at, updated_at, owner_id, attempt_id, parent_id, history, conflicted, deleted_at)
    VALUES (${'pos-c-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'att-c-1'}, ${null}, ${'{}'}, ${false}, ${null})
  `);
}

async function seedUser(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO auth_users (id, created_at, updated_at, is_anon, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${true}, ${null}),
           (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
           (${OTHER_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null}),
           (${SYNTHETIC_ACCOUNT_ID}, ${NOW_ISO}, ${NOW_ISO}, ${false}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_devices (id, created_at, updated_at, user_id, platform, device_model_name, last_seen_at, deleted_at)
    VALUES (${DEVICE_ID}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'web'}, ${'browser'}, ${NOW_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO idp_users (id, created_at, updated_at, email, name, deleted_at)
    VALUES (${IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'signedin@example.test'}, ${'SignedIn'}, ${null}),
           (${SYNTHETIC_IDP_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'synthetic-bot@example.test'}, ${'SynthBot'}, ${null})
  `);
  const tokenHash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SESSION_TOKEN}`)
    .digest('hex');
  const syntheticTokenHash = createHash('sha256')
    .update(`${AUTH_SECRET}\0${SYNTHETIC_SESSION_TOKEN}`)
    .digest('hex');
  await db.run(sql`
    INSERT INTO idp_sessions (id, created_at, updated_at, user_id, token_hash, expires_at, deleted_at)
    VALUES (${'sess-1'}, ${NOW_ISO}, ${NOW_ISO}, ${IDP_USER_ID}, ${tokenHash}, ${EXPIRES_ISO}, ${null}),
           (${'sess-synth'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_IDP_USER_ID}, ${syntheticTokenHash}, ${EXPIRES_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO auth_external_accounts (id, created_at, updated_at, user_id, provider, external_id, metadata, deleted_at)
    VALUES (${'ea-1'}, ${NOW_ISO}, ${NOW_ISO}, ${ACTOR_ID}, ${'google'}, ${'ext-1'}, ${JSON.stringify({ verified: true })}, ${null}),
           (${'ea-2'}, ${NOW_ISO}, ${NOW_ISO}, ${SIGNED_IN_ID}, ${'idp'}, ${IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null}),
           (${'ea-synth'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_ACCOUNT_ID}, ${'idp'}, ${SYNTHETIC_IDP_USER_ID}, ${JSON.stringify({ verified: true })}, ${null})
  `);
  await db.run(sql`
    INSERT INTO population_users (id, created_at, updated_at, account_id, username, email, region, paused, worker_id, device_id, generation, lease_until, deleted_at)
    VALUES (${'pop-1'}, ${NOW_ISO}, ${NOW_ISO}, ${SYNTHETIC_ACCOUNT_ID}, ${'SynthBot'}, ${'synthetic-bot@example.test'}, ${'us'}, ${false}, ${'worker-1'}, ${DEVICE_ID}, ${1}, ${EXPIRES_ISO}, ${null})
  `);
  await db.run(sql`
    INSERT INTO profile (id, created_at, updated_at, username, username_norm, deleted_at)
    VALUES (${ACTOR_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'CoalescePlayer'}, ${'coalesceplayer'}, ${null}),
           (${SIGNED_IN_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'SignedPlayer'}, ${'signedplayer'}, ${null}),
           (${OTHER_USER_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'OtherPlayer'}, ${'otherplayer'}, ${null}),
           (${SYNTHETIC_ACCOUNT_ID}, ${NOW_ISO}, ${NOW_ISO}, ${'SynthBot'}, ${'synthbot'}, ${null})
  `);
  await seedSpaceAndPuzzleContent(db);
  await seedSharedTopics(db);
}

type QueryMetrics = {
  readonly statements: string[];
  waves: number;
};

function countingSqlClient(inner: SqlClient, metrics: QueryMetrics): SqlClient {
  let inFlight = 0;
  return propagateRequestMeta(inner, {
    ...('dbScope' in inner && inner.dbScope !== undefined
      ? { dbScope: inner.dbScope }
      : {}),
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: (q) => {
      if (inFlight === 0) metrics.waves += 1;
      inFlight += 1;
      metrics.statements.push(q.sql);
      return inner.query(q).finally(() => {
        inFlight -= 1;
      });
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  });
}

async function bootServer(metrics: QueryMetrics) {
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(NOW_ISO),
  });
  let ids = 0;
  const dbScope = appPostgresDbScope();
  const env: ServerEnv = {
    clock,
    timers,
    createId: () => `id-${String(++ids)}`,
    random: () => 0.5,
    seed: 1n,
    openSqlClient: async (opts) => {
      const opened = await openRequestDb(pg.url, dbScope, {
        now: clock.now,
        connections: opts?.connections ?? 5,
        expectedReads: opts?.expectedReads,
      });
      return countingSqlClient(opened.sqlClient, metrics);
    },
    events: null,
    kv: null,
    blob: new ObjectStoreImplInMemory(),
    billing: null,
    secrets: createRecordSecretStore({
      DATABASE_URL: pg.url,
      API_URL: 'https://api.example.test',
      AUTH_SECRET: 'a'.repeat(48),
    }),
    auth: APP_AUTH_PROVIDER,
    moderation: shippedModerationRules(),
    protection: 'standard',
    serverUrl: 'https://api.example.test',
    skipDatabaseUrlPolicy: true,
    fetch: () => Promise.reject(new Error('no network in this test')),
  };
  return createServer(env, {
    app: productServerApp(APP),
    servers: composeSubServers(
      appSubServers({ billing: null, rooms: noRooms })
    ),
  });
}

async function postQuery(
  server: Awaited<ReturnType<typeof bootServer>>,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
  }[],
  options?: {
    readonly bearerToken?: string;
    readonly deviceId?: string;
  }
) {
  const res = await server.request('https://api.example.test/api/query', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-anon-id': options?.deviceId ?? DEVICE_ID,
      ...(options?.bearerToken === undefined
        ? {}
        : { authorization: `Bearer ${options.bearerToken}` }),
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({ queries }),
  });
  expect(res.status).toBe(200);
  return parseQueryResponseBody(await res.json());
}

async function migrateAndSeed(): Promise<void> {
  const setup = await openRequestDb(pg.url, appPostgresDbScope(), {
    now: () => Date.parse(NOW_ISO),
    connections: 1,
  });
  try {
    if (setup.kind !== 'postgres') {
      throw new Error('expected postgres request db');
    }
    await migrateHarnessPostgres({
      sqlClient: setup.sqlClient,
      pool: setup.pool,
      now: () => Date.parse(NOW_ISO),
    });
    await seedUser(setup.sqlClient);
  } finally {
    await setup.sqlClient.disconnect();
  }
}

function stripCheckpoint(
  entry: Record<string, unknown>
): Record<string, unknown> {
  const { checkpoint: _ignored, ...rest } = entry;
  return rest;
}

const STARTUP_QUERIES = [
  ...APP.sessionQueries.map((name) => ({ name, params: {} })),
  { name: 'matchRecord', params: { userId: ACTOR_ID } },
  { name: 'matchActivity', params: { userId: ACTOR_ID } },
  { name: 'matchLeaderboard', params: { userId: ACTOR_ID } },
  { name: 'billingSummary', params: {} },
] as const;

const EXTENDED_QUERIES = [
  ...STARTUP_QUERIES,
  { name: 'userProfileView', params: { userId: ACTOR_ID } },
  { name: 'userActivityFeed', params: { userId: ACTOR_ID } },
  { name: 'recommendedFriends', params: {} },
  { name: 'puzzleContentPlatformPacks', params: { gameId: 'numberlink' } },
  { name: 'puzzleContentPublished', params: { gameId: 'numberlink' } },
  { name: 'puzzleContentOwned', params: { gameId: 'numberlink', afterId: '' } },
  {
    name: 'puzzleContentAttemptsOwned',
    params: { gameId: 'numberlink' },
  },
  { name: 'puzzleContentPackProgress', params: { gameId: 'numberlink' } },
] as const;

await migrateAndSeed();

test('startup POST /api/query coalesces Postgres reads into two database waves with identical responses and hashes', async () => {
  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }]);

  metrics.statements.length = 0;
  metrics.waves = 0;
  const batched = await postQuery(server, STARTUP_QUERIES);
  const batchedStatements = [...metrics.statements];
  const startupWaves = metrics.waves;

  const singleResponses: Record<string, unknown>[] = [];
  for (const item of STARTUP_QUERIES) {
    const single = await postQuery(server, [item]);
    const first = single.responses[0];
    expect(first).toBeDefined();
    if (first !== undefined) singleResponses.push(first);
  }

  expect(batched.responses).toHaveLength(STARTUP_QUERIES.length);
  expect(batched.responses.map(stripCheckpoint)).toEqual(
    singleResponses.map(stripCheckpoint)
  );
  expect(startupWaves).toBeLessThanOrEqual(2);
  expect(batchedStatements.length).toBeLessThanOrEqual(7);
  expect(
    batchedStatements.some((stmt) =>
      stmt.startsWith('WITH _b0 AS MATERIALIZED')
    )
  ).toBe(true);

  metrics.statements.length = 0;
  metrics.waves = 0;
  const extended = await postQuery(server, EXTENDED_QUERIES);
  expect(extended.responses).toHaveLength(EXTENDED_QUERIES.length);
  expect(
    extended.responses.slice(-5).every((entry) => entry['status'] === 'ok')
  ).toBe(true);
  expect(metrics.waves).toBeLessThanOrEqual(2);
  expect(metrics.statements.length).toBeLessThanOrEqual(7);
});

async function measureSignedInBatch(
  server: Awaited<ReturnType<typeof bootServer>>,
  metrics: QueryMetrics,
  queries: readonly {
    readonly name: string;
    readonly params: Record<string, unknown>;
  }[]
) {
  metrics.statements.length = 0;
  metrics.waves = 0;
  const body = await postQuery(server, queries, { bearerToken: SESSION_TOKEN });
  return {
    responses: body.responses,
    statuses: body.responses.map((r) => r['status']),
    waves: metrics.waves,
    statements: [...metrics.statements],
  };
}

test('signed-in POST /api/query coalesces Wave-1 auth/prefetch and serves social, puzzle pool, and puzzle content batches in <=2 waves (1 wave warm)', async () => {
  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  const rec = await measureSignedInBatch(server, metrics, [
    { name: 'recommendedFriends', params: { limit: 8 } },
  ]);
  expect(rec.statuses).toEqual(['ok']);
  expect(rec.waves).toBe(2);
  expect(rec.statements).toHaveLength(2);
  expect(rec.statements[0]?.startsWith('WITH _b0 AS MATERIALIZED')).toBe(true);

  const otherSocial = await measureSignedInBatch(server, metrics, [
    { name: 'userProfileView', params: { userId: OTHER_USER_ID } },
    { name: 'userActivityFeed', params: { userId: OTHER_USER_ID } },
    { name: 'userFriendsList', params: { userId: OTHER_USER_ID } },
  ]);
  expect(otherSocial.statuses).toEqual(['ok', 'ok', 'ok']);
  expect(otherSocial.waves).toBe(2);
  expect(otherSocial.statements).toHaveLength(4);

  const puzzlePoolBatch = [
    {
      name: 'chessPuzzlePool',
      params: { ratingMin: 1200, ratingMax: 1599, namespace: '' },
    },
    { name: 'chessPuzzleNearest', params: { rating: 1400, namespace: '' } },
  ] as const;
  const poolCold = await measureSignedInBatch(server, metrics, puzzlePoolBatch);
  expect(poolCold.statuses).toEqual(['ok', 'ok']);
  expect(poolCold.waves).toBe(2);
  const poolWarm = await measureSignedInBatch(server, metrics, puzzlePoolBatch);
  expect(poolWarm.statuses).toEqual(['ok', 'ok']);
  expect(poolWarm.waves).toBe(1);
  expect(poolWarm.statements).toHaveLength(1);

  const contentBatch = [
    { name: 'puzzleContentEditions', params: { ids: ['ed-1'] } },
    { name: 'puzzleContentPackItems', params: { revisionId: 'rev-1' } },
  ] as const;
  const contentCold = await measureSignedInBatch(server, metrics, contentBatch);
  expect(contentCold.statuses).toEqual(['ok', 'ok']);
  expect(contentCold.waves).toBe(2);
  const contentWarm = await measureSignedInBatch(server, metrics, contentBatch);
  expect(contentWarm.statuses).toEqual(['ok', 'ok']);
  expect(contentWarm.waves).toBe(1);
  expect(contentWarm.statements).toHaveLength(1);

  const spaceBatch = [
    ...STARTUP_QUERIES,
    { name: 'spaceByLink', params: { spaceId: 'space-coalesce-1' } },
    { name: 'chessMultiplayerSpace', params: { spaceId: 'space-coalesce-1' } },
  ] as const;
  const spaceLoaded = await measureSignedInBatch(server, metrics, spaceBatch);
  expect(spaceLoaded.statuses.slice(-2)).toEqual(['ok', 'ok']);
  expect(spaceLoaded.waves).toBeLessThanOrEqual(2);

  const deniedSpace = await postQuery(server, [
    { name: 'chessMultiplayerSpace', params: { spaceId: 'space-coalesce-1' } },
  ]);
  expect(deniedSpace.responses[0]?.['status']).toBe('denied');
});

test('cold boot POST /api/query shares materialized client_config without rereading it', async () => {
  const warmupMetrics: QueryMetrics = { statements: [], waves: 0 };
  const warmupServer = await bootServer(warmupMetrics);
  await postQuery(warmupServer, [{ name: 'ownUser', params: {} }]);

  const coldMetrics: QueryMetrics = { statements: [], waves: 0 };
  const coldServer = await bootServer(coldMetrics);
  const res = await postQuery(coldServer, [
    { name: 'clientConfig', params: {} },
    { name: 'puzzleContentPlatformPacks', params: { gameId: 'chess' } },
    { name: 'puzzleContentPublished', params: { gameId: 'chess' } },
  ]);
  expect(res.responses).toHaveLength(3);
  expect(res.responses.every((item) => item['status'] === 'ok')).toBe(true);
  const clientConfigReads = coldMetrics.statements.filter((stmt) =>
    stmt.includes('client_config')
  );
  expect(clientConfigReads).toHaveLength(1);
});

test('signed-in synthetic sessions coalesce population ownership in Wave 1 and still fence stale devices', async () => {
  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  metrics.statements.length = 0;
  metrics.waves = 0;
  const syntheticRes = await postQuery(
    server,
    [{ name: 'ownProfile', params: {} }],
    { bearerToken: SYNTHETIC_SESSION_TOKEN, deviceId: DEVICE_ID }
  );
  expect(syntheticRes.responses.map((r) => r['status'])).toEqual(['ok']);
  expect(metrics.waves).toBe(2);
  expect(metrics.statements).toHaveLength(2);
  expect(metrics.statements[0]).toContain('population_users');

  const wrongDeviceRes = await server.request(
    'https://api.example.test/api/query',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-anon-id': OTHER_DEVICE_ID,
        authorization: `Bearer ${SYNTHETIC_SESSION_TOKEN}`,
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'ownProfile', params: {} }] }),
    }
  );
  expect(wrongDeviceRes.status).toBe(401);
});

function expectPopulatedSpaceAndPuzzles(
  responses: readonly Record<string, unknown>[]
): void {
  expect(responses[0]).toMatchObject({
    status: 'ok',
    tables: {
      chess_multiplayer_players: [expect.objectContaining({ id: 'cp-1' })],
      chess_multiplayer_games: [expect.objectContaining({ id: 'cg-1' })],
    },
  });
  expect(responses[3]).toMatchObject({
    status: 'ok',
    tables: {
      puzzle_content_documents: [expect.objectContaining({ id: 'doc-own-1' })],
      puzzle_content_drafts: [expect.objectContaining({ id: 'draft-own-1' })],
      puzzle_content_revisions: [expect.objectContaining({ id: 'rev-own-1' })],
      puzzle_content_publications: [
        expect.objectContaining({ id: 'doc-own-1' }),
      ],
    },
  });
  expect(responses[4]).toMatchObject({
    status: 'ok',
    tables: {
      puzzle_content_attempts: [expect.objectContaining({ id: 'att-own-1' })],
      puzzle_content_positions: [expect.objectContaining({ id: 'pos-own-1' })],
      puzzle_content_revisions: [expect.objectContaining({ id: 'rev-own-1' })],
    },
  });
}

test('non-self match profiles, space snapshots, and populated puzzle loads stay within 2 DB waves', async () => {
  const metrics: QueryMetrics = { statements: [], waves: 0 };
  const server = await bootServer(metrics);
  await postQuery(server, [{ name: 'ownUser', params: {} }], {
    bearerToken: SESSION_TOKEN,
  });

  const otherProfileBatch = await measureSignedInBatch(server, metrics, [
    { name: 'matchRecord', params: { userId: OTHER_USER_ID } },
    { name: 'matchActivity', params: { userId: OTHER_USER_ID } },
    { name: 'matchLeaderboard', params: { userId: OTHER_USER_ID } },
    { name: 'userProfileView', params: { userId: OTHER_USER_ID } },
    { name: 'userActivityFeed', params: { userId: OTHER_USER_ID } },
  ]);
  expect(otherProfileBatch.statuses).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  expect(otherProfileBatch.waves).toBe(2);

  const spaceAndPuzzlesBatch = await measureSignedInBatch(server, metrics, [
    { name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } },
    { name: 'puzzleContentPlatformPacks', params: { gameId: 'chess' } },
    { name: 'puzzleContentPublished', params: { gameId: 'chess' } },
    { name: 'puzzleContentOwned', params: { gameId: 'chess', afterId: '' } },
    { name: 'puzzleContentAttemptsOwned', params: { gameId: 'chess' } },
    { name: 'puzzleContentPackProgress', params: { gameId: 'chess' } },
  ]);
  expect(spaceAndPuzzlesBatch.statuses).toEqual([
    'ok',
    'ok',
    'ok',
    'ok',
    'ok',
    'ok',
  ]);
  expect(spaceAndPuzzlesBatch.waves).toBe(2);
  expectPopulatedSpaceAndPuzzles(spaceAndPuzzlesBatch.responses);

  const deniedSpace = await postQuery(
    server,
    [{ name: 'chessMultiplayerSpace', params: { spaceId: SPACE_ID } }],
    { bearerToken: SYNTHETIC_SESSION_TOKEN, deviceId: DEVICE_ID }
  );
  expect(deniedSpace.responses.map((r) => r['status'])).toEqual(['denied']);
});
