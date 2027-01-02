import { parseJsonValue } from '@platform/matchmaking-sql-shared/matchmaker-internals';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { scopedDeciderForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  membershipRole,
  readSpaceMembership,
} from '@product/space-membership-shared/stored-space-presence';
import { isOwnSpaceHere } from '@product/spaces-shared/actor-visible-spaces-sql';
import {
  blockBetweenSql,
  filterBlockedHostsSql,
} from '@product/spaces-shared/host-block-sql';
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

const audience: { sql?: typeof import('./match-audience') } = {};

function matchHostConditions(spaceId: string, actor: string) {
  const seats = sql`(game.white_id,game.black_id,game.red_id,game.blue_id)`;
  return sql`s.id = ${spaceId} AND p.owner_id = s.host_member_id
      AND NOT EXISTS (
        SELECT 1 FROM chess_multiplayer_players AS host
        JOIN chess_multiplayer_games AS game ON game.id=host.game_id
        WHERE host.owner_id=s.host_member_id AND ${blockBetweenSql(actor, seats)}
          AND COALESCE(${actor} IN ${seats}, FALSE) = FALSE
      )
    ${filterBlockedHostsSql(actor)}`;
}

function currentOrDeleted(players: readonly Record<string, unknown>[]) {
  const current = new Set(
    players.filter((p) => p['deleted_at'] == null).map((p) => p['game_id'])
  );
  return (game: Record<string, unknown>) =>
    game['deleted_at'] != null || current.has(game['id']);
}

function stripArchiveColumns(
  row: Record<string, unknown>
): Record<string, unknown> {
  if (
    !('mh_m' in row) &&
    !('mh_r' in row) &&
    !('mh_p' in row) &&
    !('mh_w' in row) &&
    !('mh_b' in row)
  ) {
    return row;
  }
  const { mh_m: _m, mh_r: _r, mh_p: _p, mh_w: _w, mh_b: _b, ...clean } = row;
  return clean;
}

// The session query names the match in the same table on the same device.
function namesItsMatch(game: Record<string, unknown>): Record<string, unknown> {
  return { ...game, match_id: game['match_id'] ?? game['id'] };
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
  bringsOthers: {
    chess_multiplayer_players: (row, { actorId, pushTopic }) =>
      row['owner_id'] !== actorId || pushTopic !== `user:${actorId}`,
  },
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
    const [membership, decide] = await Promise.all([
      readSpaceMembership(db, params.spaceId, actor),
      scopedDeciderForActor(db, {
        identity: ctx.env,
        nowMs,
        clientAtMs: nowMs,
      }),
    ]);
    const spacePresence = membershipRole(membership, actor);
    if (!decide(PERMISSION.gameMultiplayerWatch, { spacePresence }).allowed)
      return false;
    audience.sql ??= await import('./match-audience');
    if (membership?.host_member_id === actor.memberId) return true;
    const [match] = await db.query(
      audience.sql.matchAdmissionSql(params.spaceId, actor.memberId)
    );
    return match === undefined || match.admitted === 1;
  },
  async run(ctx, params) {
    audience.sql ??= await import('./match-audience');
    const queries = audience.sql.matchSpaceSql(
      matchHostConditions(params.spaceId, ctx.env.actorId)
    );
    const [players, games, searches, profiles] = await Promise.all([
      ctx.db.query(queries.players),
      ctx.db.query(queries.games),
      ctx.db.query(queries.searches),
      ctx.db.query(queries.profiles),
    ]);
    const kept = games.filter(currentOrDeleted(players));
    const needsArchive = kept.some(
      (game) =>
        game['outcome'] !== 'ongoing' &&
        (game['pgn'] === '' || game['fen'] === '') &&
        game['mh_p'] != null
    );
    const hydratedGames = needsArchive
      ? await (
          await import('@product/match-history-shared/match-history-archive')
        ).hydrateArchivedGameRowsAsync(kept)
      : kept.map(stripArchiveColumns);
    return {
      profile: profiles,
      chess_multiplayer_players: players,
      chess_multiplayer_games: hydratedGames.map(namesItsMatch),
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
