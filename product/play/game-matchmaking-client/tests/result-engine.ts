import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { sessionQuery } from '@platform/sync-engine-results-shared/session-queries';
import { hashResultSnapshot } from '@platform/sync-engine-shared/canonical';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineLocalSchema } from '@platform/sync-engine-shared/tables';
import type {
  QueryRequestItem,
  QueryResponse,
} from '@platform/sync-engine-shared/v2';
import {
  matchKeptActivity,
  matchKeptRecord,
  PROFILE_KEPT_QUERIES,
} from '@product/game-matchmaking-shared/profile-kept-games';
import {
  matchActivity,
  matchLeaderboard,
  matchRecord,
  PROFILE_MATCH_QUERIES,
} from '@product/game-matchmaking-shared/profile-match-queries';
import { flush } from 'solid-js';

export type Db = ReturnType<typeof SqlClientImplBunSqlite.openMemory>;

export const ME = 'me';
const REGISTRY = queryRegistry([
  ...PROFILE_MATCH_QUERIES,
  ...PROFILE_KEPT_QUERIES,
]);

export function okResponse(value: unknown, checkpoint: string): QueryResponse {
  const result = {
    value,
    sources: ['chess_multiplayer_games'],
    sourceAsOf: null,
    period: null,
  };
  return { status: 'ok', checkpoint, hash: hashResultSnapshot(result), result };
}

const PROFILE_SESSION_QUERIES = [
  sessionQuery(matchRecord, { userId: ME }),
  sessionQuery(matchActivity, { userId: ME }),
  sessionQuery(matchLeaderboard, { userId: ME }),
];

export const PROFILE_OPENED_QUERIES = [
  ...PROFILE_SESSION_QUERIES,
  sessionQuery(matchKeptRecord, { userId: ME }),
  sessionQuery(matchKeptActivity, { userId: ME }),
];

export async function openEngine(
  db: Db,
  postQueries: (
    requests: readonly QueryRequestItem[]
  ) => Promise<readonly QueryResponse[]>,
  sessionQueries: typeof PROFILE_SESSION_QUERIES = PROFILE_SESSION_QUERIES
): Promise<SyncEngine> {
  const time = createHarnessClock({ startMs: Date.UTC(2026, 11, 1) });
  return createLocalSyncEngine({
    db,
    localSchema: { domainSchema: syncEngineLocalSchema, cacheTableNames: [] },
    mutationRegistry: {},
    getMutationEnv: () => ({
      actorId: ME,
      deviceId: 'device',
      accountId: ME,
      isAnon: false,
      now: () => new Date(time.clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => 'device',
    sessionQueries,
    postQueries,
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
    queryRegistry: REGISTRY,
  });
}

export async function settle(): Promise<void> {
  for (let turn = 0; turn < 300; turn += 1) {
    await Promise.resolve();
    flush();
  }
}
