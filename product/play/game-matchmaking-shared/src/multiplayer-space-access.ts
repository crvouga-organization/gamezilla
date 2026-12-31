import sql, { idents } from '@platform/sql-shared/sql';
import { rememberRead } from '@platform/sync-engine-shared/define-mutation';
import type {
  MutationCtx,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  decideInMutationSnapshot,
  type MutationPermissionSnapshot,
  readMutationPermissionSnapshot,
} from '@product/permissions-shared/mutation-permission-snapshot';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { storedSpacePresence } from '@product/space-membership-shared/stored-space-presence';
import { MULTIPLAYER_GAME_COLUMNS, type MultiplayerGame } from './game-state';

const QUALIFIED_GAME_COLUMNS = idents(
  MULTIPLAYER_GAME_COLUMNS.map((column) => `g.${column}`)
);

function isMultiplayerGameRows(value: unknown): value is MultiplayerGame[] {
  return Array.isArray(value);
}

export function readParticipantGameRow(
  tx: MutationDb,
  spaceId: string,
  gameId: string
): Promise<MultiplayerGame[]> {
  return rememberRead(
    tx,
    `multiplayer-participant-game:${spaceId}:${gameId}`,
    () =>
      tx.query(sql<MultiplayerGame>`
        SELECT ${QUALIFIED_GAME_COLUMNS} FROM chess_multiplayer_games AS g
        JOIN chess_multiplayer_players AS p ON p.game_id = g.id
        JOIN spaces AS s ON s.host_member_id = p.owner_id
        WHERE g.id = ${gameId} AND s.id = ${spaceId}
          AND (s.stopped_at IS NULL AND s.ended_at IS NULL) AND s.deleted_at IS NULL AND g.deleted_at IS NULL AND p.deleted_at IS NULL`),
    isMultiplayerGameRows
  );
}

export async function multiplayerSpaceScope(ctx: MutationCtx, spaceId: string) {
  return {
    spacePresence: await storedSpacePresence(ctx.tx, spaceId, {
      memberId: ctx.env.actorId,
      accountId: ctx.env.accountId ?? null,
      deviceId: ctx.env.deviceId ?? ctx.env.actorId,
    }),
  };
}

export type MultiplayerSpaceScope = Awaited<
  ReturnType<typeof multiplayerSpaceScope>
>;

export function requireMultiplayerSpaceScope(
  scope: MultiplayerSpaceScope,
  permissions: MutationPermissionSnapshot
): MultiplayerSpaceScope {
  const decision = decideInMutationSnapshot(
    permissions,
    PERMISSION.gameMultiplayerWatch,
    scope
  );
  if (!decision.allowed)
    throw new MutationError(
      'CHESS_SPACE_REQUIRED',
      'Multiplayer game needs a space.'
    );
  return scope;
}

type AuthorizedMultiplayerParticipant = {
  readonly permissions: MutationPermissionSnapshot;
  readonly people: readonly string[];
};

async function readMultiplayerParticipant(
  ctx: MutationCtx,
  args: { spaceId: string; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<AuthorizedMultiplayerParticipant> {
  const [scope, permissions, rows] = await Promise.all([
    multiplayerSpaceScope(ctx, args.spaceId),
    existingPermissions === undefined
      ? readMutationPermissionSnapshot(ctx)
      : Promise.resolve(existingPermissions),
    ctx.tx.query(sql<{
      white_id: string;
      black_id: string;
      red_id: string | null;
      blue_id: string | null;
    }>`
      SELECT g.white_id, g.black_id, g.red_id, g.blue_id FROM chess_multiplayer_games AS g
      JOIN chess_multiplayer_players AS p ON p.game_id = g.id
      JOIN spaces AS s ON s.host_member_id = p.owner_id
      WHERE g.id = ${args.gameId} AND s.id = ${args.spaceId}
        AND (s.stopped_at IS NULL AND s.ended_at IS NULL) AND s.deleted_at IS NULL AND g.deleted_at IS NULL AND p.deleted_at IS NULL`),
  ]);
  const watch = decideInMutationSnapshot(
    permissions,
    PERMISSION.gameMultiplayerWatch,
    scope
  );
  if (!watch.allowed)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  const game = rows[0];
  if (game === undefined)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  const people = [
    game.white_id,
    game.black_id,
    game.red_id,
    game.blue_id,
  ].filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (!people.includes(ctx.env.actorId))
    throw new MutationError(
      'CHESS_MATCHED_ONLY',
      'Only the matched people can move multiplayer pieces.'
    );
  return { permissions, people };
}

export async function requireMultiplayerParticipant(
  ctx: MutationCtx,
  args: { spaceId: string; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<MutationPermissionSnapshot> {
  return (await readMultiplayerParticipant(ctx, args, existingPermissions))
    .permissions;
}

export async function requireMultiplayerParticipantGame(
  ctx: MutationCtx,
  args: { spaceId: string; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<{
  readonly permissions: MutationPermissionSnapshot;
  readonly game: MultiplayerGame;
}> {
  const [scope, permissions, rows] = await Promise.all([
    multiplayerSpaceScope(ctx, args.spaceId),
    existingPermissions === undefined
      ? readMutationPermissionSnapshot(ctx)
      : Promise.resolve(existingPermissions),
    readParticipantGameRow(ctx.tx, args.spaceId, args.gameId),
  ]);
  const watch = decideInMutationSnapshot(
    permissions,
    PERMISSION.gameMultiplayerWatch,
    scope
  );
  if (!watch.allowed)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  const game = rows[0];
  if (game === undefined)
    throw new MutationError(
      'CHESS_GAME_UNAVAILABLE',
      'No multiplayer game is available to you.'
    );
  if (
    ![game.white_id, game.black_id, game.red_id, game.blue_id].includes(
      ctx.env.actorId
    )
  )
    throw new MutationError(
      'CHESS_MATCHED_ONLY',
      'Only the matched people can move multiplayer pieces.'
    );
  return { permissions, game };
}

export const MATCH_WATCH_LIMIT = 8;

export function matchAudienceSql(spaceId: string, viewer: string) {
  return audience<MultiplayerGame>(spaceId, viewer, sql`g.*`);
}

export function matchAdmissionSql(spaceId: string, viewer: string) {
  return audience<{ id: string }>(spaceId, viewer, sql`g.id`);
}

function audience<T>(
  spaceId: string,
  viewer: string,
  fields: ReturnType<typeof sql>
) {
  return sql<T & { admitted: number }>`
    WITH target AS (
      SELECT g.id, g.white_id, g.black_id, g.red_id, g.blue_id, g.stakes FROM spaces s
      JOIN chess_multiplayer_players p ON p.owner_id = s.host_member_id
      JOIN chess_multiplayer_games g ON g.id = p.game_id
      WHERE s.id = ${spaceId} AND s.stopped_at IS NULL AND s.ended_at IS NULL
        AND s.deleted_at IS NULL AND p.deleted_at IS NULL AND g.deleted_at IS NULL
    ), seats AS (
      SELECT white_id AS person FROM target UNION SELECT black_id FROM target
      UNION SELECT red_id FROM target UNION SELECT blue_id FROM target
    ), guests AS (
      SELECT u.user_id, u.created_at, s.id AS space_id
      FROM target g
      JOIN chess_multiplayer_players p ON p.game_id = g.id AND p.deleted_at IS NULL
      JOIN spaces s ON s.host_member_id = p.owner_id AND p.owner_id IN (SELECT person FROM seats)
      JOIN spaces_users u ON u.space_id = s.id
      WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL
        AND u.deleted_at IS NULL AND u.joined = ${true}
        AND NOT EXISTS (SELECT 1 FROM seats WHERE person = u.user_id)
        AND (g.stakes = 'casual' OR EXISTS (
          SELECT 1 FROM friends_friendships f WHERE f.deleted_at IS NULL AND
            ((f.user_low = u.user_id AND f.user_high = s.host_member_id)
            OR (f.user_high = u.user_id AND f.user_low = s.host_member_id))))
        AND NOT EXISTS (
          SELECT 1 FROM friends_blocks b WHERE b.deleted_at IS NULL AND
            ((b.blocker_id = u.user_id AND b.blocked_id IN (SELECT person FROM seats))
            OR (b.blocked_id = u.user_id AND b.blocker_id IN (SELECT person FROM seats))))
        AND NOT EXISTS (
          SELECT 1 FROM profile_privacy_settings ps
          WHERE ps.owner_id IN (SELECT person FROM seats) AND ps.deleted_at IS NULL
            AND (COALESCE(ps.presence_visibility, 'everyone') NOT IN ('everyone','friends')
            OR ((ps.account_private = ${true} OR ps.presence_visibility = 'friends')
              AND NOT EXISTS (
                SELECT 1 FROM friends_friendships f WHERE f.deleted_at IS NULL AND
                  ((f.user_low = u.user_id AND f.user_high = ps.owner_id)
                  OR (f.user_high = u.user_id AND f.user_low = ps.owner_id))))))
    ), audience AS (
      SELECT user_id, ROW_NUMBER() OVER (ORDER BY MIN(created_at), user_id) AS place
      FROM guests GROUP BY user_id
    ), admitted_people AS (
      SELECT person FROM seats
      UNION SELECT j.user_id FROM guests j
      JOIN audience a ON a.user_id = j.user_id
      WHERE j.space_id = ${spaceId} AND a.place <= ${MATCH_WATCH_LIMIT}
    )
    SELECT ${fields}, CASE WHEN v.person IS NULL THEN 0 ELSE 1 END AS admitted
    FROM target t
    JOIN chess_multiplayer_games g ON g.id = t.id
    LEFT JOIN admitted_people v ON v.person = ${viewer}`;
}
