import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

async function openMutationDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  return db;
}

function conflictError(): Error & { readonly code: string } {
  return Object.assign(
    new Error('could not serialize access due to concurrent update'),
    { code: '40001' }
  );
}

function buildScopeRetryApp(
  middlewareScoped: SqlClient,
  onAttempt: (
    attempt: number,
    cached: readonly Record<string, unknown>[] | undefined
  ) => void
) {
  let attempts = 0;
  let idSeq = 0;
  const probe = defineMutation({
    name: 'scopeProbe',
    args: z.object({}).strict(),
    async run() {
      if (attempts === 1) throw conflictError();
    },
  });
  const time = createHarnessClock({ startMs: Date.UTC(2026, 11, 20) });
  return createSyncApp({
    resolveAuth: async (_request, sqlClient) => {
      attempts += 1;
      const cached =
        sqlClient === undefined
          ? undefined
          : requestReadSharing.getRows(
              sqlClient,
              'access',
              'client_config:all'
            );
      onAttempt(attempts, cached === undefined ? undefined : await cached);
      return {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
      };
    },
    getSql: () => middlewareScoped,
    queries: queryRegistry([]),
    mutations: mutationRegistry([probe]),
    now: time.clock.now,
    createId: () => `id-${++idSeq}`,
    nextCheckpoint: () => '1',
  });
}

test('POST /mutations reuses the middleware RequestReadScope on attempt 1 and uses a fresh scope on conflict retry', async () => {
  const rawDb = await openMutationDb();
  const seenByAttempt: Array<readonly Record<string, unknown>[] | undefined> =
    [];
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
    const app = buildScopeRetryApp(middlewareScoped, (_attempt, cached) => {
      seenByAttempt.push(cached);
    });
    const response = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'mut-scope-1',
            name: 'scopeProbe',
            args: '{}',
            clientId: 'client-1',
            seq: 1,
            createdAt: '2026-12-20T00:00:00.000Z',
            originTraceparent: null,
          },
        ],
      }),
    });
    expect(response.status).toBe(200);
    expect(seenByAttempt).toEqual([
      [{ id: 'billing_enabled', value: true, deleted_at: null }],
      undefined,
    ]);
  } finally {
    await rawDb.disconnect();
  }
});
