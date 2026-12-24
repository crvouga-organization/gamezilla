import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { createExternalReads } from '@platform/sync-engine-server/external-reads';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { insertGame, openGamesDb } from './result-query-fixture';

const gameCount = defineQuery({
  name: 'gameCount',
  result: z.number(),
  retention: 'essential',
});

const providerBalance = defineQuery({
  name: 'providerBalance',
  result: z.number(),
  sources: ['external:provider'],
});

const queryBodySchema = z.object({
  responses: z.array(
    z.object({ status: z.string(), code: z.string().optional() })
  ),
});

function slowProviderApp(
  db: SqlClient,
  time: ReturnType<typeof createHarnessClock>
) {
  const never = new Promise<number>(() => undefined);
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'device',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => db,
    queries: queryRegistry([gameCount, providerBalance]),
    queryRunners: resultRunnerRegistry([
      implementQuery(gameCount, {
        async run({ db: reader }) {
          const [row] = await reader.query(
            sql<{
              n: number;
            }>`SELECT COUNT(*) AS n FROM games WHERE deleted_at IS NULL`
          );
          return Number(row?.['n'] ?? 0);
        },
      }),
      implementQuery(providerBalance, {
        async compose({ external }) {
          const read = await external.read(
            {
              key: 'balance',
              result: z.number(),
              maxAgeMs: 1_000,
              timeoutMs: 500,
            },
            () => never
          );
          return read.value;
        },
      }),
    ]),
    composed: {
      external: createExternalReads({
        now: time.clock.now,
        timers: time.timers,
      }),
      timers: time.timers,
      timeoutMs: 800,
    },
    mutations: mutationRegistry([]),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
}

async function withGamesDb(
  body: (db: SqlClient) => Promise<void>
): Promise<void> {
  const db = await openGamesDb();
  try {
    await body(db);
  } finally {
    await db.disconnect();
  }
}

test('one slow provider-backed query is bounded and never holds an unrelated result hostage', async () =>
  withGamesDb(async (db) => {
    await insertGame(db, 'g1', 'alice');
    const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
    const app = slowProviderApp(db, time);
    const pending = app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [
          {
            name: 'providerBalance',
            params: {},
            supportsRetryableErrors: true,
          },
          { name: 'gameCount', params: {}, supportsRetryableErrors: true },
        ],
      }),
    });
    for (let turn = 0; turn < 400; turn += 1) await Promise.resolve();
    time.clock.advance(500);
    const res = await pending;
    const body = queryBodySchema.parse(await res.json());
    expect(body.responses[0]).toMatchObject({
      status: 'retry_later',
      code: 'source_slow',
    });
    expect(body.responses[1]).toMatchObject({ status: 'ok' });
  }));
