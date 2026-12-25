import { describe, expect, test } from 'bun:test';
import { SqlClientImplEmulatesPostgres } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import sql from '@platform/sql-shared/sql';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const tally = defineQuery({
  name: 'tally',
  result: z.object({ games: z.number(), lessons: z.number() }),
});

const countAbsent = sql<{ n: number }>`SELECT COUNT(*) AS n FROM lessons`;
const countGames = sql<{ n: number }>`SELECT COUNT(*) AS n FROM games`;

const runner = implementQuery(tally, {
  async run({ db }) {
    const optional = async () => {
      try {
        const [row] = await db.query(countAbsent);
        return Number(row?.['n']);
      } catch (error) {
        if (!String(error).includes('does not exist')) throw error;
        return 0;
      }
    };
    const [lessons, [games]] = await Promise.all([
      optional(),
      db.query(countGames),
    ]);
    const [again] = await db.query(countGames);
    return { games: Number(games?.['n']) + Number(again?.['n']), lessons };
  },
});

describe('a result query on a composition without an optional table', () => {
  // regression: snapshot-fallback-aborts-transaction
  test('the fallback leaves the rest of the snapshot readable', async () => {
    const db = SqlClientImplEmulatesPostgres.open({ seed: 1 });
    await db.connect();
    await db.run(sql`CREATE TABLE games (id TEXT PRIMARY KEY)`);
    await db.run(sql`INSERT INTO games (id) VALUES ('g1')`);
    const app = createSyncApp({
      resolveAuth: async () => ({
        actorId: 'alice',
        deviceId: 'phone',
        accountId: 'alice',
        isAnon: false,
      }),
      getSql: () => db,
      queries: queryRegistry([tally]),
      queryRunners: resultRunnerRegistry([runner]),
      mutations: mutationRegistry([]),
      now: () => 0,
      createId: () => 'id',
      nextCheckpoint: () => '1',
    });
    const response = await app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({ queries: [{ name: 'tally', params: {} }] }),
    });
    expect(await response.text()).toContain('"games":2');
    await db.disconnect();
  });
});
