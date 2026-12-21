import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import type { SyncAppAuth } from '@pkgs/sync-engine-server-ts/sync-app-auth';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import type { AuthErrorBody } from '@pkgs/sync-engine-shared-ts/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import * as z from 'zod';
import { openGamesDb } from './result-query-fixture';

async function yieldMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function wrapWaveCounter(inner: SqlClient) {
  let inFlight = 0;
  let waves = 0;
  const db: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    query: async (q) => {
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      await yieldMicrotasks();
      const rows = await inner.query(q);
      inFlight -= 1;
      return rows;
    },
    run: (q) => inner.run(q),
    prepare: (q) => inner.prepare(q),
    transaction: (fn, mode) => inner.transaction(fn, mode),
  };
  return {
    db,
    getWaves: () => waves,
    resetWaves: () => {
      waves = 0;
    },
  };
}

const actorResponseSchema = z.object({
  responses: z.array(
    z.object({
      tables: z
        .object({
          games: z.array(z.object({ actor: z.string().optional() })).optional(),
        })
        .optional(),
    })
  ),
});

const actorEcho = defineQuery({
  name: 'actorEcho',
  limit: 1,
  async run(ctx) {
    if (ctx.env.actorId === 'crash-hint') {
      throw new Error('speculative crash must not leak');
    }
    const rows = await ctx.db.query(sql`SELECT id FROM games`);
    return {
      games: rows.map((row) => ({ ...row, actor: ctx.env.actorId })),
    };
  },
});

const ALICE_AUTH: SyncAppAuth = {
  actorId: 'alice',
  deviceId: 'dev-1',
  accountId: 'alice',
  isAnon: false,
};

async function openAuthHintHarness() {
  const rawDb = await openGamesDb();
  await rawDb.run(sql`INSERT INTO games (id) VALUES (${'g-1'})`);
  const tracker = wrapWaveCounter(rawDb);
  const truncated: string[] = [];
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  const state: {
    auth: SyncAppAuth | AuthErrorBody;
    hint: SyncAppAuth | undefined;
  } = { auth: ALICE_AUTH, hint: ALICE_AUTH };
  const app = createSyncApp({
    resolveAuth: async (_req, sqlClient) => {
      await sqlClient?.query(
        sql<{ readonly id: string }>`SELECT id FROM games`
      );
      return state.auth;
    },
    resolveAuthHint: () => state.hint,
    getSql: () => tracker.db,
    queries: queryRegistry([actorEcho]),
    mutations: mutationRegistry([]),
    onQueryTruncated: (clip) => truncated.push(clip.queryName),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
  const post = () =>
    app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'actorEcho', params: {} }] }),
    });
  return { rawDb, tracker, state, truncated, post };
}

test('POST /query with warm resolveAuthHint overlaps read-only queries with resolveAuth in 1 wave', async () => {
  const { rawDb, tracker, post } = await openAuthHintHarness();
  try {
    tracker.resetWaves();
    const res = await post();
    expect(res.status).toBe(200);
    expect(tracker.getWaves()).toBe(1);
    const body = actorResponseSchema.parse(await res.json());
    expect(body.responses[0]?.tables?.games?.[0]?.actor).toBe('alice');
  } finally {
    await rawDb.disconnect();
  }
});

test('POST /query discards mismatched or rejected speculative reads without leaking errors or side effects', async () => {
  const { rawDb, state, truncated, post } = await openAuthHintHarness();
  try {
    state.hint = {
      actorId: 'crash-hint',
      deviceId: 'dev-1',
      accountId: 'crash-hint',
      isAnon: false,
    };
    state.auth = {
      actorId: 'bob',
      deviceId: 'dev-1',
      accountId: 'bob',
      isAnon: false,
    };
    const mismatch = await post();
    expect(mismatch.status).toBe(200);
    const body = actorResponseSchema.parse(await mismatch.json());
    expect(body.responses[0]?.tables?.games?.[0]?.actor).toBe('bob');

    state.auth = { error: 'auth', reason: 'expired' };
    truncated.length = 0;
    const rejected = await post();
    expect(rejected.status).toBe(401);
    expect(truncated).toEqual([]);
  } finally {
    await rawDb.disconnect();
  }
});
