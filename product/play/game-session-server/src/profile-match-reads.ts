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
  hiddenPlayersSql,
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

type FinishedReadCacheEntry<T> = {
  readonly version: string;
  readonly byUser: Map<string, Promise<T>>;
};

type FinishedReadCaches<T> = WeakMap<
  RequestReadScope,
  FinishedReadCacheEntry<T>
>;

const summaryCaches: FinishedReadCaches<FinishedSummary> = new WeakMap();
const recordCaches: FinishedReadCaches<FinishedRecord> = new WeakMap();

function finishedGamesBucketFor<T>(
  caches: FinishedReadCaches<T>,
  scope: RequestReadScope,
  version: string
): Map<string, Promise<T>> {
  const existing = caches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.byUser;
  }
  const fresh: FinishedReadCacheEntry<T> = { version, byUser: new Map() };
  caches.set(scope, fresh);
  return fresh.byUser;
}

async function sessionRowsFor(
  db: QueryCtx['db'],
  userId: string
): Promise<readonly Row[] | undefined> {
  const sessionGames = readSharedUserMultiplayerGames(db, userId, 'cached');
  if (sessionGames === undefined) return undefined;
  const shared = await sessionGames;
  return shared.length <= MULTIPLAYER_SESSION_ROWS_LIMIT
    ? finishedGamesFromSession(shared)
    : undefined;
}

function shareFinishedRead<T>(
  db: QueryCtx['db'],
  read: {
    readonly caches: FinishedReadCaches<T>;
    readonly userId: string;
    readonly viewer?: string;
  },
  query: () => Promise<T>,
  fromSession: (rows: readonly Row[]) => T
): Promise<T> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return query();
  const byUser = finishedGamesBucketFor(
    read.caches,
    scope,
    JSON.stringify(
      read.viewer === undefined
        ? [requestReadVersion(scope, FINISHED_GAMES_CACHE_KEY)]
        : [
            read.viewer,
            requestReadVersion(scope, FINISHED_GAMES_CACHE_KEY),
            requestReadVersion(scope, 'friends_blocks'),
          ]
    )
  );
  const cached = byUser.get(read.userId);
  if (cached !== undefined) return cached;
  const resolve = async (): Promise<T> => {
    const rows = await sessionRowsFor(db, read.userId);
    return rows === undefined ? query() : fromSession(rows);
  };
  const promise = resolve().catch((error: unknown) => {
    if (byUser.get(read.userId) === promise) byUser.delete(read.userId);
    throw error;
  });
  byUser.set(read.userId, promise);
  return promise;
}

export function readFinishedSummary(
  ctx: QueryCtx,
  userId: string,
  controls: readonly OfferedMatchControl[]
): Promise<FinishedSummary> {
  const viewer = ctx.env.actorId;
  return shareFinishedRead(
    ctx.db,
    { caches: summaryCaches, userId, viewer },
    async () =>
      parseFinishedSummary(
        await ctx.db.query(await finishedSummarySql(userId, viewer, controls)),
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
    { caches: recordCaches, userId },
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

export async function hiddenPlayers(
  ctx: QueryCtx,
  owner: string,
  rows: readonly Row[]
) {
  if (!rows.length) return new Set<string>();
  const hidden = await ctx.db.query(hiddenPlayersSql(owner, ctx.env.actorId));
  return new Set(hidden.map((row) => String(row['person'])));
}
