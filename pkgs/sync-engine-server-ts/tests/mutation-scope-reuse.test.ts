import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@pkgs/sql-client-sqlite-root-shared-ts/impl-emulates-sqlite';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';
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
    run() {
      if (attempts === 1) return Promise.reject(conflictError());
      return Promise.resolve();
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
  const seenByAttempt: (readonly Record<string, unknown>[] | undefined)[] = [];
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
