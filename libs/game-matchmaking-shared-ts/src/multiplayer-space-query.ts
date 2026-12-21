import { scopedDeciderForActor } from '@libs/permissions-shared-ts/decide-for-actor';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { storedSpacePresence } from '@libs/spaces-shared-ts/stored-space-presence';
import {
  getRequestReadScope,
  propagateRequestMeta,
  type RequestReadScope,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryCtx,
} from '@pkgs/sync-engine-shared-ts/queries-types';
import * as z from 'zod';

type Row = Record<string, unknown>;

type MultiplayerSpaceTables = {
  readonly profile: Row[];
  readonly chess_multiplayer_players: Row[];
  readonly chess_multiplayer_games: Row[];
  readonly chess_opponent_searches: Row[];
};

const MULTIPLAYER_SPACE_CACHE_KEY = 'chess_multiplayer_space';

type PrefetchedSpaceCacheEntry = {
  readonly version: number;
  readonly bySpace: Map<string, Promise<MultiplayerSpaceTables>>;
};

const prefetchedSpaceCaches = new WeakMap<
  RequestReadScope,
  PrefetchedSpaceCacheEntry
>();

function spaceBucketFor(
  scope: RequestReadScope,
  version: number
): Map<string, Promise<MultiplayerSpaceTables>> {
  const existing = prefetchedSpaceCaches.get(scope);
  if (existing !== undefined && existing.version === version) {
    return existing.bySpace;
  }
  const fresh: PrefetchedSpaceCacheEntry = { version, bySpace: new Map() };
  prefetchedSpaceCaches.set(scope, fresh);
  return fresh.bySpace;
}

function takePrefetchedSpaceTables(
  db: object,
  spaceId: string
): Promise<MultiplayerSpaceTables> | undefined {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return undefined;
  const cached = prefetchedSpaceCaches.get(scope);
  if (
    cached === undefined ||
    cached.version !== requestReadVersion(scope, MULTIPLAYER_SPACE_CACHE_KEY)
  ) {
    return undefined;
  }
  const hit = cached.bySpace.get(spaceId);
  if (hit !== undefined) cached.bySpace.delete(spaceId);
  return hit;
}

function isRecordRow<T extends Record<string, unknown>>(
  row: unknown
): row is T {
  return typeof row === 'object' && row !== null && !Array.isArray(row);
}

async function queryRecordRows<T extends Record<string, unknown>>(
  ctx: QueryCtx,
  query: Sql<T>
): Promise<T[]> {
  const rows = await ctx.db.query(query);
  if (!rows.every(isRecordRow<T>)) {
    throw new Error('multiplayer space query returned a non-record row');
  }
  return rows;
}

function withOptionalLimit(query: Sql<unknown>, limit?: number): Sql<unknown> {
  return limit === undefined ? query : sql`${query} LIMIT ${limit + 1}`;
}

function spaceParticipantProfilesSql(spaceId: string): Sql<unknown> {
  return sql`
    WITH space_games AS (
      SELECT g.white_id, g.black_id, g.red_id, g.blue_id
      FROM chess_multiplayer_games AS g
      INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
      INNER JOIN spaces AS s ON s.id = ${spaceId} AND p.owner_id = s.host_member_id
    ),
    participant_ids AS (
      SELECT white_id AS id FROM space_games WHERE white_id IS NOT NULL AND white_id <> ''
      UNION
      SELECT black_id AS id FROM space_games WHERE black_id IS NOT NULL AND black_id <> ''
      UNION
      SELECT red_id AS id FROM space_games WHERE red_id IS NOT NULL AND red_id <> ''
      UNION
      SELECT blue_id AS id FROM space_games WHERE blue_id IS NOT NULL AND blue_id <> ''
    )
    SELECT p.id, p.created_at, p.updated_at,
      CASE WHEN p.deleted_at IS NULL THEN p.username ELSE '' END AS username,
      CASE WHEN p.deleted_at IS NULL THEN p.username_norm ELSE NULL END AS username_norm,
      CASE WHEN p.deleted_at IS NULL THEN p.avatar_config ELSE NULL END AS avatar_config,
      CASE WHEN p.deleted_at IS NULL THEN p.account_kind ELSE NULL END AS account_kind,
      p.username_changed_at, p.deleted_at
    FROM profile AS p
    INNER JOIN participant_ids AS pid ON pid.id = p.id
    ORDER BY p.id
  `;
}

async function readMultiplayerSpaceTables(
  db: QueryCtx['db'],
  spaceId: string,
  limit?: number
): Promise<MultiplayerSpaceTables> {
  const [players, games, searches, profiles] = await Promise.all([
    db.query(
      withOptionalLimit(
        sql`
          SELECT p.* FROM chess_multiplayer_players AS p
          INNER JOIN spaces AS s ON s.id = ${spaceId} AND p.owner_id = s.host_member_id
          ORDER BY p.id
        `,
        limit
      )
    ),
    db.query(
      withOptionalLimit(
        sql`
          SELECT g.* FROM chess_multiplayer_games AS g
          INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
          INNER JOIN spaces AS s ON s.id = ${spaceId} AND p.owner_id = s.host_member_id
          ORDER BY g.id
        `,
        limit
      )
    ),
    db.query(
      withOptionalLimit(
        sql`
          SELECT os.* FROM chess_opponent_searches AS os
          INNER JOIN spaces AS s ON s.id = ${spaceId} AND os.owner_id = s.host_member_id
          ORDER BY os.id
        `,
        limit
      )
    ),
    db.query(withOptionalLimit(spaceParticipantProfilesSql(spaceId), limit)),
  ]);
  return {
    profile: profiles,
    chess_multiplayer_players: players,
    chess_multiplayer_games: games,
    chess_opponent_searches: searches,
  };
}

export const multiplayerSpaceQuery = defineQuery({
  name: 'chessMultiplayerSpace',
  params: z.object({ spaceId: z.string().min(1) }),
  entryChannel: (params) => [`room:${params.spaceId}`],
  sampleParams: { spaceId: 'friday-chess' },
  async authorize(ctx, params) {
    const db = propagateRequestMeta(ctx.db, {
      query: <T extends Record<string, unknown>>(query: Sql<T>) =>
        queryRecordRows(ctx, query),
    });
    const actor = {
      memberId: ctx.env.actorId,
      accountId: ctx.env.accountId ?? null,
      deviceId: ctx.env.deviceId ?? ctx.env.actorId,
    };
    const nowMs = ctx.env.now().getTime();
    const scope = getRequestReadScope(ctx.db);
    const prefetched =
      scope === undefined
        ? undefined
        : readMultiplayerSpaceTables(
            ctx.db,
            params.spaceId,
            DEFAULT_QUERY_LIMIT
          );
    void prefetched?.catch(() => undefined);
    const [spacePresence, decide] = await Promise.all([
      storedSpacePresence(db, params.spaceId, actor),
      scopedDeciderForActor(db, {
        identity: ctx.env,
        nowMs,
        clientAtMs: nowMs,
      }),
    ]);
    const allowed = decide(PERMISSION.gameMultiplayerWatch, {
      spacePresence,
    }).allowed;
    if (scope !== undefined && prefetched !== undefined) {
      const bySpace = spaceBucketFor(
        scope,
        requestReadVersion(scope, MULTIPLAYER_SPACE_CACHE_KEY)
      );
      if (allowed) {
        bySpace.set(params.spaceId, prefetched);
      } else {
        bySpace.delete(params.spaceId);
      }
    }
    return allowed;
  },
  async run(ctx, params) {
    const prefetched = takePrefetchedSpaceTables(ctx.db, params.spaceId);
    if (prefetched !== undefined) return prefetched;
    return readMultiplayerSpaceTables(ctx.db, params.spaceId);
  },
});
