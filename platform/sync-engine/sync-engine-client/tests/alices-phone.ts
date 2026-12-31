import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import type { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';

export type EngineOptions = Parameters<typeof createLocalSyncEngine>[0];

export async function settle(): Promise<void> {
  for (let turn = 0; turn < 800; turn += 1) await Promise.resolve();
}

export async function createPhone(startsAt: string) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  const { clock, timers } = createHarnessClock({
    startMs: Date.parse(startsAt),
  });
  let ids = 0;
  const createId = (): string => {
    ids += 1;
    return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
  };
  const env = {
    actorId: 'alice',
    deviceId: 'phone',
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(clock.now()),
    createId,
  };
  const options = {
    db,
    getMutationEnv: () => env,
    getClientId: () => 'phone',
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: clock.now,
    timers,
    createId,
    reconcileIntervalMs: 0,
  } satisfies Partial<EngineOptions>;
  return { db, clock, env, options };
}
