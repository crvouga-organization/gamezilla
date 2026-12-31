import { parseJsonValue } from '@platform/matchmaking-sql-shared/matchmaker-internals';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { scopedDeciderForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { storedSpacePresence } from '@product/space-membership-shared/stored-space-presence';
import { isOwnSpaceHere } from '@product/spaces-shared/actor-visible-spaces-sql';
import { visibleHostSql } from '@product/spaces-shared/host-block-sql';
import * as z from 'zod';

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

function visibleMatchHost(spaceId: string, actor: string) {
  const seats = sql`(game.white_id,game.black_id,game.red_id,game.blue_id)`;
  return sql`INNER JOIN spaces AS s ON s.id = ${spaceId} AND p.owner_id = s.host_member_id
      AND ${visibleHostSql(actor)}
      AND NOT EXISTS (
        SELECT 1 FROM chess_multiplayer_players AS host
        JOIN chess_multiplayer_games AS game ON game.id=host.game_id
        JOIN friends_blocks AS b ON b.deleted_at IS NULL AND (
          (b.blocker_id=${actor} AND b.blocked_id IN ${seats})
          OR (b.blocked_id=${actor} AND b.blocker_id IN ${seats}))
        WHERE host.owner_id=s.host_member_id
          AND COALESCE(${actor} IN ${seats}, FALSE) = FALSE
      )`;
}

export const multiplayerSpaceQuery = defineQuery({
  hydrates: [
    'chess_multiplayer_games',
    'chess_multiplayer_players',
    'chess_opponent_searches',
    'profile',
  ],
  name: 'chessMultiplayerSpace',
  changesWith: 'followed',
  heldByNewOwner: isOwnSpaceHere,
  params: z.object({ spaceId: z.string().min(1) }),
  entryChannel: (params, ctx) => [
    `room:${params.spaceId}`,
    `user:${ctx.actorId}`,
  ],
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
    const [spacePresence, decide] = await Promise.all([
      storedSpacePresence(db, params.spaceId, actor),
      scopedDeciderForActor(db, {
        identity: ctx.env,
        nowMs,
        clientAtMs: nowMs,
      }),
    ]);
    return decide(PERMISSION.gameMultiplayerWatch, { spacePresence }).allowed;
  },
  async run(ctx, params) {
    const hostJoin = visibleMatchHost(params.spaceId, ctx.env.actorId);
    const [players, games, searches, profiles] = await Promise.all([
      ctx.db.query(sql`
SELECT p.* FROM chess_multiplayer_players AS p
${hostJoin}
ORDER BY p.id
`),
      ctx.db.query(sql`
SELECT g.* FROM chess_multiplayer_games AS g
INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
${hostJoin}
ORDER BY g.id
`),
      ctx.db.query(sql`
SELECT p.* FROM chess_opponent_searches AS p
${hostJoin}
ORDER BY p.id
`),
      ctx.db.query(sql`
WITH space_games AS (
  SELECT g.white_id, g.black_id, g.red_id, g.blue_id
  FROM chess_multiplayer_games AS g
  INNER JOIN chess_multiplayer_players AS p ON p.game_id = g.id
  ${hostJoin}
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
`),
    ]);
    return {
      profile: profiles,
      chess_multiplayer_players: players,
      chess_multiplayer_games: games,
      chess_opponent_searches: searches
        .filter(
          (row) =>
            row['deleted_at'] != null ||
            row['standing'] !== 'waiting' ||
            row['space_id'] === params.spaceId
        )
        .map((row) => ({ ...row, formulas: parseJsonValue(row['formulas']) })),
    };
  },
});
