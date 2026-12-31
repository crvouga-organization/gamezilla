import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadSharing,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  MULTIPLAYER_SESSION_ROWS_LIMIT,
  readSharedUserMultiplayerGames,
} from '@product/game-matchmaking-shared/multiplayer-session-query';
import {
  finishedRecordSql,
  finishedSummarySql,
  KEPT_GAMES,
  keptSummarySql,
} from './finished-game-sql';
import {
  type FinishedRecord,
  type FinishedSummary,
  finishedGamesFromSession,
  type KeptSummary,
  parseFinishedRecord,
  parseFinishedSummary,
  parseKeptSummary,
  type Row,
} from './finished-game-summary';
import type { OfferedMatchControl } from './match-control-catalog';

const FINISHED_GAMES_CACHE_KEY = 'chess_multiplayer_games';

type FinishedReadCacheEntry = {
  readonly version: number;
  readonly byKey: Map<string, Promise<unknown>>;
};

const finishedGamesCaches = new WeakMap<
  RequestReadScope,
  FinishedReadCacheEntry
>();

function finishedGamesBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<unknown>> {
  const existing = finishedGamesCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byKey;
  }
  const fresh: FinishedReadCacheEntry = { version, byKey: new Map() };
  finishedGamesCaches.set(scope, fresh);
  return fresh.byKey;
}

async function sessionRowsFor(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly Row[] | undefined> {
  const sessionGames = readSharedUserMultiplayerGames(db, userId);
  if (sessionGames === undefined) return undefined;
  const shared = await sessionGames;
  return shared.length <= MULTIPLAYER_SESSION_ROWS_LIMIT
    ? finishedGamesFromSession(shared)
    : undefined;
}

function shareFinishedRead<T>(
  db: QueryCtx['db'],
  read: { readonly kind: 'summary' | 'record'; readonly userId: string },
  query: () => Promise<T>,
  fromSession: (rows: readonly Row[]) => T
): Promise<T> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return query();
  const byKey = finishedGamesBucketFor(
    scope,
    requestReadVersion(scope, FINISHED_GAMES_CACHE_KEY)
  );
  const key = `${read.kind}:${read.userId}`;
  const cached = byKey.get(key);
  if (cached !== undefined) return cached as Promise<T>;
  const resolve = async (): Promise<T> => {
    const rows = await sessionRowsFor(db, read.userId);
    return rows === undefined ? query() : fromSession(rows);
  };
  const promise = resolve().catch((error: unknown) => {
    if (byKey.get(key) === promise) byKey.delete(key);
    throw error;
  });
  byKey.set(key, promise);
  return promise;
}

export function readFinishedSummary(
  db: QueryCtx['db'],
  userId: string,
  controls: readonly OfferedMatchControl[]
): Promise<FinishedSummary> {
  return shareFinishedRead(
    db,
    { kind: 'summary', userId },
    async () =>
      parseFinishedSummary(
        await db.query(await finishedSummarySql(userId, controls)),
        userId
      ),
    (rows) => ({ kind: 'raw', rows })
  );
}

export function readFinishedRecord(
  db: QueryCtx['db'],
  userId: string,
  offered: ReadonlySet<string>
): Promise<FinishedRecord> {
  return shareFinishedRead(
    db,
    { kind: 'record', userId },
    async () =>
      parseFinishedRecord(
        await db.query(await finishedRecordSql(userId)),
        offered
      ),
    (rows) => ({ kind: 'raw', rows })
  );
}

export async function readKeptSummary(
  db: QueryCtx['db'],
  userId: string
): Promise<KeptSummary> {
  const raw = requestReadSharing.getRows(
    db,
    KEPT_GAMES,
    `${KEPT_GAMES}:${userId}`
  );
  if (raw !== undefined) return { kind: 'raw', rows: await raw };
  const rows = await requestReadSharing.shareRows(
    db,
    KEPT_GAMES,
    `${KEPT_GAMES}_summary:${userId}`,
    async () => db.query(await keptSummarySql(userId))
  );
  return parseKeptSummary(rows);
}
