import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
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
  return { db, getWaves: () => waves };
}

function makePrefetchedQuery() {
  const prefetched = new Map<string, Promise<unknown>>();
  return defineQuery({
    hydrates: ['games'],
    name: 'gatedPrefetch',
    params: z.object({ spaceId: z.string().min(1) }),
    prefetch(db, paramsList) {
      for (const { spaceId } of paramsList) {
        prefetched.set(
          spaceId,
          db.query(sql<{ readonly id: string }>`SELECT id FROM games`)
        );
      }
    },
    async authorize(ctx, { spaceId }) {
      const hit = prefetched.get(spaceId);
      if (hit !== undefined) {
        await hit;
        return true;
      }
      await ctx.db.query(sql<{ readonly id: string }>`SELECT id FROM games`);
      return true;
    },
    async run(ctx) {
      return { games: await ctx.db.query(sql`SELECT id FROM games`) };
    },
  });
}

test('POST /query runs QueryDef.prefetch in Wave 1 with resolveAuth so authorized queries finish in 2 waves', async () => {
  const rawDb = await openGamesDb();
  try {
    const tracker = wrapWaveCounter(rawDb);
    const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
    const app = createSyncApp({
      resolveAuth: async (_request, sqlClient) => {
        await sqlClient?.query(
          sql<{ readonly id: string }>`SELECT id FROM games`
        );
        return {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
        };
      },
      getSql: () => tracker.db,
      queries: queryRegistry([makePrefetchedQuery()]),
      mutations: mutationRegistry([]),
      now: time.clock.now,
      createId: () => 'id',
      nextCheckpoint: () => '1',
    });
    const res = await app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [{ name: 'gatedPrefetch', params: { spaceId: 'space-1' } }],
      }),
    });
    expect(res.status).toBe(200);
    expect(tracker.getWaves()).toBe(2);
  } finally {
    await rawDb.disconnect();
  }
});
