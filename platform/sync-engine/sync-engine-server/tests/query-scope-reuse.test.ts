import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { openGamesDb } from './result-query-fixture';

function buildExistingScopeApp(
  middlewareScoped: SqlClient,
  onSeen: (rows: readonly Record<string, unknown>[] | undefined) => void
) {
  const scopeProbe = defineQuery({
    hydrates: ['games'],
    name: 'existingScopeProbe',
    async run(ctx) {
      const cached = requestReadSharing.getRows(
        ctx.db,
        'access',
        'client_config:all'
      );
      onSeen(cached === undefined ? undefined : await cached);
      return { games: [] };
    },
  });
  const time = createHarnessClock({ startMs: Date.UTC(2026, 0, 1) });
  return createSyncApp({
    resolveAuth: async () => ({
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => middlewareScoped,
    queries: queryRegistry([scopeProbe]),
    mutations: mutationRegistry([]),
    now: time.clock.now,
    createId: () => 'id',
    nextCheckpoint: () => '1',
  });
}

test('POST /query preserves an existing RequestReadScope attached by request middleware', async () => {
  const rawDb = await openGamesDb();
  let seenCached: readonly Record<string, unknown>[] | undefined;
  try {
    const middlewareScoped = attachRequestReadScope<SqlClient>({
      connect: () => rawDb.connect(),
      disconnect: () => rawDb.disconnect(),
      query: (q) => rawDb.query(q),
      run: (q) => rawDb.run(q),
      prepare: (q) => rawDb.prepare(q),
      transaction: (fn, mode) => rawDb.transaction(fn, mode),
    });
    await requestReadSharing.shareRows(
      middlewareScoped,
      'access',
      'client_config:all',
      async () => [{ id: 'billing_enabled', value: true, deleted_at: null }]
    );
    const app = buildExistingScopeApp(middlewareScoped, (rows) => {
      seenCached = rows;
    });
    const res = await app.request('http://test/query', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        queries: [{ name: 'existingScopeProbe', params: {} }],
      }),
    });
    expect(res.status).toBe(200);
    expect(seenCached).toEqual([
      { id: 'billing_enabled', value: true, deleted_at: null },
    ]);
  } finally {
    await rawDb.disconnect();
  }
});
