import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
} from '@platform/sync-engine-client/create-mutation-client';
import { QUEUED_MUTATION } from '@platform/sync-engine-client/framework-options';
import { syncEngineLocalSchema } from '@platform/sync-engine-shared/tables';

test('a new engine has the write code loaded, so no first write waits to download it', async () => {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const time = createHarnessClock();
  const engine = await createLocalSyncEngine({
    db,
    localSchema: { domainSchema: syncEngineLocalSchema, cacheTableNames: [] },
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: 'alice',
      deviceId: 'device',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(time.clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => 'device',
    sessionQueries: [],
    postQueries: async (requests) =>
      requests.map(() => ({ status: 'not_modified' as const })),
    postMutations: async () => ({
      ok: true,
      serverTimeMs: 0,
      verdicts: [],
      ackSeq: 0,
    }),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
    enableMutationUpload: false,
  });
  try {
    expect(QUEUED_MUTATION.peek()?.writeQueuedMutation).toBeFunction();
    expect(LOCAL_WRITE_CAPTURE.peek()).toBeDefined();
    expect(AST_MUTATION_SQL.peek()).toBeDefined();
  } finally {
    await engine.disconnect();
    await db.disconnect();
  }
});
