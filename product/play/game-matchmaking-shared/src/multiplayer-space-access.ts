import { present } from '@platform/assert-shared/present';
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

type ActiveGameSpace = { readonly id: string };

function queryActiveSpaces(tx: Pick<MutationDb, 'query'>, person: string) {
  return tx.query(sql<ActiveGameSpace>`
    WITH active_spaces AS (
      SELECT s.id
      FROM spaces s
      WHERE s.host_member_id = ${person}
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
      UNION
      SELECT s.id
      FROM spaces_users u
      INNER JOIN spaces s ON s.id = u.space_id
      WHERE u.user_id = ${person}
        AND u.deleted_at IS NULL
        AND s.deleted_at IS NULL
        AND s.stopped_at IS NULL
        AND s.ended_at IS NULL
    )
    SELECT active_spaces.id
    FROM active_spaces
    ORDER BY active_spaces.id
  `);
}

export function readActiveGameSpaces(
  tx: Pick<MutationDb, 'query'>,
  person: string
): Promise<readonly ActiveGameSpace[]> {
  return rememberRead<readonly ActiveGameSpace[]>(
    tx,
    `game-session-spaces:${person}`,
    () => queryActiveSpaces(tx, person),
    (rows): rows is readonly ActiveGameSpace[] =>
      Array.isArray(rows) &&
      rows.every(
        (row: unknown) =>
          typeof row === 'object' &&
          row !== null &&
          'id' in row &&
          typeof row.id === 'string'
      )
  );
}

function isMultiplayerGameRows(value: unknown): value is MultiplayerGame[] {
  return Array.isArray(value);
}

export function readParticipantGameRow(
  tx: MutationDb,
  spaceId: string | undefined,
  gameId: string,
  actorId?: string
): Promise<MultiplayerGame[]> {
  if (spaceId === undefined) {
    const ownerId = present(
      actorId,
      'actorId is required for standalone participant lookup'
    );
    return rememberRead(
      tx,
      `multiplayer-participant-game:standalone:${ownerId}:${gameId}`,
      () =>
        tx.query(sql<MultiplayerGame>`
          SELECT ${QUALIFIED_GAME_COLUMNS} FROM chess_multiplayer_games AS g
          JOIN chess_multiplayer_players AS p ON p.game_id = g.id
          WHERE g.id = ${gameId} AND p.owner_id = ${ownerId}
            AND g.deleted_at IS NULL AND p.deleted_at IS NULL`),
      isMultiplayerGameRows
    );
  }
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

type SeatRow = {
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id?: string | null | undefined;
  readonly blue_id?: string | null | undefined;
};

function requireSeatedActor(game: SeatRow | undefined, actorId: string) {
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
  if (!people.includes(actorId))
    throw new MutationError(
      'CHESS_MATCHED_ONLY',
      'Only the matched people can move multiplayer pieces.'
    );
  return people;
}

async function readMultiplayerParticipant(
  ctx: MutationCtx,
  args: { spaceId?: string | undefined; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<AuthorizedMultiplayerParticipant> {
  const permissionsP =
    existingPermissions === undefined
      ? readMutationPermissionSnapshot(ctx)
      : Promise.resolve(existingPermissions);
  if (args.spaceId === undefined) {
    const [permissions, rows] = await Promise.all([
      permissionsP,
      ctx.tx.query(sql<SeatRow>`
        SELECT g.white_id, g.black_id, g.red_id, g.blue_id FROM chess_multiplayer_games AS g
        JOIN chess_multiplayer_players AS p ON p.game_id = g.id
        WHERE g.id = ${args.gameId} AND p.owner_id = ${ctx.env.actorId}
          AND g.deleted_at IS NULL AND p.deleted_at IS NULL`),
    ]);
    return {
      permissions,
      people: requireSeatedActor(rows[0], ctx.env.actorId),
    };
  }
  const [scope, permissions, rows] = await Promise.all([
    multiplayerSpaceScope(ctx, args.spaceId),
    permissionsP,
    ctx.tx.query(sql<SeatRow>`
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
  return {
    permissions,
    people: requireSeatedActor(rows[0], ctx.env.actorId),
  };
}

export async function requireMultiplayerParticipant(
  ctx: MutationCtx,
  args: { spaceId?: string | undefined; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<MutationPermissionSnapshot> {
  return (await readMultiplayerParticipant(ctx, args, existingPermissions))
    .permissions;
}

export async function requireMultiplayerParticipantGame(
  ctx: MutationCtx,
  args: { spaceId?: string | undefined; gameId: string },
  existingPermissions?: MutationPermissionSnapshot
): Promise<{
  readonly permissions: MutationPermissionSnapshot;
  readonly game: MultiplayerGame;
}> {
  const permissionsP =
    existingPermissions === undefined
      ? readMutationPermissionSnapshot(ctx)
      : Promise.resolve(existingPermissions);
  if (args.spaceId === undefined) {
    const [permissions, rows] = await Promise.all([
      permissionsP,
      readParticipantGameRow(ctx.tx, undefined, args.gameId, ctx.env.actorId),
    ]);
    const game = rows[0];
    requireSeatedActor(game, ctx.env.actorId);
    return {
      permissions,
      game: present(game, 'standalone multiplayer game'),
    };
  }
  const [scope, permissions, rows] = await Promise.all([
    multiplayerSpaceScope(ctx, args.spaceId),
    permissionsP,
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
  requireSeatedActor(game, ctx.env.actorId);
  return {
    permissions,
    game: present(game, 'multiplayer game'),
  };
}
