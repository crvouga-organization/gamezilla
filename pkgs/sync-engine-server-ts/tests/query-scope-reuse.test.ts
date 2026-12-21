import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
import { openGamesDb } from './result-query-fixture';

function buildExistingScopeApp(
  middlewareScoped: SqlClient,
  onSeen: (rows: readonly Record<string, unknown>[] | undefined) => void
) {
  const scopeProbe = defineQuery({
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
    resolveAuth: () =>
      Promise.resolve({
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
      () =>
        Promise.resolve([
          { id: 'billing_enabled', value: true, deleted_at: null },
        ])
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
