import {
  defineOutboxConsumer,
  defineOutboxPassOn,
  type OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { OutboxPrepareCtx } from '@platform/outbox-shared/types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { emitTamperRefusal } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import type {
  ApplyRoomSeedGrantCtx,
  RoomAdmittedCtx,
  RoomGrantsCtx,
  RoomSeedGrantCtx,
} from '@product/app-module-shared/server';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { emptyMatchRoomIfOver } from '@product/game-matchmaking-shared/live-match-command';
import {
  signMatchGrantToken,
  verifyAndSeedMatchRoomGrant,
} from '@product/game-matchmaking-shared/match-grant';
import {
  MATCH_ROOM_MODULE,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomGameSchema,
  matchRoomTopic,
  SeedMatchRoom,
} from '@product/game-matchmaking-shared/match-room';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import type { MatchPublication } from '@product/game-matchmaking-shared/publish-match-game';
import { endSpaceSearches } from '@product/game-matchmaking-shared/search-projection';
import {
  readMatchSeatControls,
  SeatControlChanged,
  type SeatControlChangedPayload,
} from '@product/game-matchmaking-shared/simulation-execution';
import {
  readOpeningSeatControls,
  readStandaloneSeatControls,
} from '@product/game-matchmaking-shared/standalone-seat-controls';
import {
  decideGrantsOnServer,
  readAccessAhead,
} from '@product/permissions-server/decide-on-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  membershipRole,
  spaceMembershipsSql,
} from '@product/space-membership-shared/stored-space-presence';
import { spaceRoomMembershipChanged } from '@product/spaces-shared/space-withdrawal';

function queryMatchRoomAccess(ctx: RoomGrantsCtx, gameId: string) {
  return Promise.all([
    ctx.db.query(
      spaceMembershipsSql(
        ctx.actor.memberId,
        sql`s.host_member_id IN (SELECT p.owner_id FROM chess_multiplayer_players AS p
        JOIN chess_multiplayer_games AS g ON g.id = p.game_id
        WHERE p.game_id = ${gameId} AND p.deleted_at IS NULL AND g.deleted_at IS NULL
          AND ${ctx.actor.memberId} IN (g.white_id, g.black_id, g.red_id, g.blue_id))`
      )
    ),
    ctx.db.query(sql<{ readonly blocked: number }>`
      SELECT 1 AS blocked FROM friends_blocks AS b
      JOIN chess_multiplayer_players AS p
        ON p.game_id = ${gameId} AND p.deleted_at IS NULL
      WHERE b.deleted_at IS NULL
        AND (
          (b.blocker_id = ${ctx.actor.memberId} AND b.blocked_id = p.owner_id)
          OR (b.blocker_id = p.owner_id AND b.blocked_id = ${ctx.actor.memberId})
        )
      LIMIT 1`),
    ctx.db.query(sql<{ readonly game_id: string }>`
      SELECT p.game_id FROM chess_multiplayer_players AS p
      JOIN chess_multiplayer_games AS g ON g.id = p.game_id
      WHERE p.game_id = ${gameId}
        AND p.owner_id = ${ctx.actor.memberId}
        AND p.deleted_at IS NULL AND g.deleted_at IS NULL
        AND ${ctx.actor.memberId} IN (g.white_id, g.black_id, g.red_id, g.blue_id)
      ORDER BY p.id
      LIMIT 1`),
  ]);
}

async function resolveMatchRoomGrants(
  ctx: RoomGrantsCtx,
  memberships: Awaited<ReturnType<typeof queryMatchRoomAccess>>[0],
  hasSeat: boolean
): Promise<readonly string[]> {
  const grantLists = await Promise.all(
    memberships.map((membership) =>
      decideGrantsOnServer(ctx.db, {
        actor: ctx.actor,
        keys: [
          PERMISSION.gameMultiplayerWatch,
          PERMISSION.gameMultiplayerPlay,
          PERMISSION.gameMultiplayerResign,
        ],
        nowMs: ctx.nowMs,
        scope: { spacePresence: membershipRole(membership, ctx.actor) },
      })
    )
  );
  const spaceGrants = grantLists.find((grants) =>
    grants.includes(PERMISSION.gameMultiplayerWatch)
  );
  if (spaceGrants !== undefined) return spaceGrants;
  if (!hasSeat) return [];
  const standaloneGrants = await decideGrantsOnServer(ctx.db, {
    actor: ctx.actor,
    keys: [PERMISSION.gameMultiplayerPlay, PERMISSION.gameMultiplayerResign],
    nowMs: ctx.nowMs,
    scope: { spacePresence: null },
  });
  return standaloneGrants.includes(PERMISSION.gameMultiplayerPlay)
    ? [PERMISSION.gameMultiplayerWatch, ...standaloneGrants]
    : [];
}

export async function multiplayerRoomGrants(
  ctx: RoomGrantsCtx
): Promise<readonly string[]> {
  if (!ctx.topic.startsWith(`${MATCH_ROOM_MODULE}:`)) return [];
  if (ctx.actor.accountId !== ctx.actor.memberId) return [];
  const gameId = ctx.topic.slice(MATCH_ROOM_MODULE.length + 1);
  readAccessAhead(ctx.db, ctx);
  const [memberships, blocks, seated] = await queryMatchRoomAccess(ctx, gameId);
  if (blocks.length > 0) {
    emitTamperRefusal({
      code: 'blocked_actor_match_room',
      layer: 'matchmaking',
      reason: 'denied match room grants due to active block relationship',
    });
    return [];
  }
  return resolveMatchRoomGrants(ctx, memberships, seated.length > 0);
}

const endSpaceSearchesConsumer = defineOutboxConsumer({
  id: 'chess.end-space-searches',
  on: spaceRoomMembershipChanged,
  async handler(ctx, change) {
    if (change.change === 'joined') return {};
    return {
      notifyUserIds: await endSpaceSearches(
        ctx.tx,
        change.spaceId,
        change.change === 'left' ? change.memberId : null,
        ctx.clock.now()
      ),
    };
  },
});

function matchOwnerIds(game: MatchRoomGame): readonly string[] {
  return multiplayerPeople({
    white_id: game.white_id,
    black_id: game.black_id,
    red_id: game.red_id ?? null,
    blue_id: game.blue_id ?? null,
  });
}

async function seedRoomSeatControls(
  rooms: RoomServicePort,
  db: OutboxPrepareCtx['db'],
  game: MatchRoomGame
): Promise<void> {
  const controls = await readStandaloneSeatControls(db, matchOwnerIds(game));
  await Promise.all(
    controls.map(async (control) => {
      const receipt = await rooms.send(
        matchRoomTopic(game.id),
        `chess.seat-control:${JSON.stringify([control.ownerId, control.epoch])}`,
        SeatControlChanged(control),
        { mayBegin: false }
      );
      if (!receipt.ok)
        throw new Error('matched room refused its seat control projection');
    })
  );
}

function isOpening(game: MatchRoomGame): boolean {
  return game.outcome === 'ongoing' && game.revision === 0;
}

function needsSeatControlSeed(
  game: MatchRoomGame,
  state: Parameters<typeof matchRoomGame>[0]
): boolean {
  return (
    isOpening(game) &&
    matchRoomGame(state) !== null &&
    Object.keys(readMatchSeatControls(state)).length === 0
  );
}

async function tellMatchRoom(
  rooms: RoomServicePort,
  { db, eventId }: OutboxPrepareCtx,
  { initialPublication, ...game }: MatchPublication
): Promise<void> {
  if (!eventId) throw new Error('Missing match publication identity');
  const opening = isOpening(game);
  if (opening && initialPublication === true) return;
  const isLast = game.outcome !== 'ongoing';
  const send = async (
    payload:
      | ReturnType<typeof MultiplayerGameChanged>
      | ReturnType<typeof SeedMatchRoom>,
    mayBegin: boolean
  ) => {
    const receipt = await rooms.send(
      matchRoomTopic(game.id),
      `match-publication:${eventId}`,
      payload,
      { isLast, mayBegin }
    );
    if (!receipt.ok) throw new Error('matched room refused its SQL projection');
    return receipt;
  };
  if (!opening || initialPublication !== true) {
    const told = await send(MultiplayerGameChanged(game), false);
    if (!opening || matchRoomGame(told.state) !== null) {
      if (needsSeatControlSeed(game, told.state))
        await seedRoomSeatControls(rooms, db, game);
      return;
    }
  }
  const controls = await readOpeningSeatControls(
    db,
    game.id,
    matchOwnerIds(game)
  );
  if (controls === null) return;
  const games = new MultiplayerGameRepository(db);
  const begun = await send(
    controls.length === 0
      ? MultiplayerGameChanged(game)
      : SeedMatchRoom({ game, controls }),
    true
  );
  if (begun.isFirst !== true) return;
  await emptyMatchRoomIfOver({ rooms, games }, game.id);
}

function matchRoomSeatControlConsumer(rooms: RoomServicePort) {
  return defineOutboxPassOn({
    id: 'chess.match-room-seat-control',
    on: SeatControlChanged,
    passOn: async (ctx, change) => {
      const games = await ctx.db.query(sql<{ readonly game_id: string }>`
        SELECT p.game_id
        FROM chess_multiplayer_players AS p
        JOIN chess_multiplayer_games AS g ON g.id = p.game_id
        WHERE p.owner_id = ${change.ownerId}
          AND p.deleted_at IS NULL
          AND g.deleted_at IS NULL
          AND g.outcome = 'ongoing'`);
      await Promise.all(
        games.map(async (game) => {
          const receipt = await rooms.send(
            matchRoomTopic(game.game_id),
            `chess.seat-control:${JSON.stringify([change.ownerId, change.epoch])}`,
            SeatControlChanged(change),
            { mayBegin: false }
          );
          if (!receipt.ok)
            throw new Error('matched room refused its seat control update');
        })
      );
    },
  });
}

function matchRoomMembershipConsumer(rooms: RoomServicePort) {
  return defineOutboxPassOn({
    id: 'chess.match-room-membership',
    on: spaceRoomMembershipChanged,
    passOn: async (ctx, change) => {
      if (change.change === 'joined') return;
      const games = await ctx.db.query(sql<{
        game_id: string;
      }>`SELECT p.game_id FROM chess_multiplayer_players AS p
      JOIN spaces AS s ON s.host_member_id = p.owner_id
      JOIN chess_multiplayer_games AS g ON g.id = p.game_id
      WHERE s.id = ${change.spaceId}
        AND p.deleted_at IS NULL
        AND g.deleted_at IS NULL
        AND g.outcome = 'ongoing'`);
      await Promise.all(
        games.map((game) =>
          rooms.disconnect(
            matchRoomTopic(game.game_id),
            change.change === 'ended' ? null : change.memberId
          )
        )
      );
    },
  });
}

type OpeningGrantRow = {
  readonly id: string;
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id: string | null;
  readonly blue_id: string | null;
  readonly fen: string;
  readonly pgn: string;
  readonly revision: number;
  readonly turn: string;
  readonly outcome: string;
  readonly winners: string | null;
  readonly reason: string | null;
  readonly time_control: string | null;
  readonly white_ms: number | null;
  readonly black_ms: number | null;
  readonly red_ms: number | null;
  readonly blue_ms: number | null;
  readonly clock_at_ms: number | null;
  readonly paused_at_ms: number | null;
  readonly draw_offer_by: string | null;
  readonly rematch_offer_by: string | null;
  readonly draw_votes: string | null;
  readonly rematch_votes: string | null;
  readonly rematch_of: string | null;
  readonly white_rating: string | null;
  readonly black_rating: string | null;
  readonly red_rating: string | null;
  readonly blue_rating: string | null;
  readonly white_rating_diff: number | null;
  readonly black_rating_diff: number | null;
  readonly red_rating_diff: number | null;
  readonly blue_rating_diff: number | null;
  readonly setup_ready: string | null;
  readonly turn_due_ms: number | null;
  readonly turn_due_revision: number | null;
  readonly stand_ins: string | null;
  readonly seat_changes: number | null;
  readonly stakes: string | null;
  readonly ctrl_owner_id: string | null;
  readonly ctrl_client_id: string | null;
  readonly ctrl_token_hash: string | null;
  readonly ctrl_epoch: number | null;
};

function controlsFromGrantRows(
  rows: readonly OpeningGrantRow[]
): SeatControlChangedPayload[] {
  const seen = new Set<string>();
  const controls: SeatControlChangedPayload[] = [];
  for (const row of rows) {
    if (
      row.ctrl_owner_id === null ||
      row.ctrl_client_id === null ||
      row.ctrl_token_hash === null ||
      row.ctrl_epoch === null ||
      row.ctrl_epoch <= 0 ||
      seen.has(row.ctrl_owner_id)
    )
      continue;
    seen.add(row.ctrl_owner_id);
    controls.push({
      ownerId: row.ctrl_owner_id,
      clientId: row.ctrl_client_id,
      tokenHash: row.ctrl_token_hash,
      epoch: row.ctrl_epoch,
    });
  }
  return controls;
}

function gameFromGrantRow(row: OpeningGrantRow): MatchRoomGame | null {
  const {
    ctrl_owner_id: _o,
    ctrl_client_id: _c,
    ctrl_token_hash: _t,
    ctrl_epoch: _e,
    ...fields
  } = row;
  const parsed = matchRoomGameSchema.safeParse(fields);
  return parsed.success ? parsed.data : null;
}

export async function issueMatchSeedGrant(
  ctx: RoomSeedGrantCtx
): Promise<string | null> {
  if (!ctx.topic.startsWith(`${MATCH_ROOM_MODULE}:`)) return null;
  if (ctx.actor.accountId !== ctx.actor.memberId) return null;
  const gameId = ctx.topic.slice(MATCH_ROOM_MODULE.length + 1);
  const actorId = ctx.actor.memberId;
  const rows = await ctx.db.query(sql<OpeningGrantRow>`
    SELECT g.id, g.white_id, g.black_id, g.red_id, g.blue_id,
      g.fen, g.pgn, g.revision, g.turn, g.outcome, g.winners, g.reason,
      g.time_control, g.white_ms, g.black_ms, g.red_ms, g.blue_ms,
      g.clock_at_ms, g.paused_at_ms, g.draw_offer_by, g.rematch_offer_by,
      g.draw_votes, g.rematch_votes, g.rematch_of,
      g.white_rating, g.black_rating, g.red_rating, g.blue_rating,
      g.white_rating_diff, g.black_rating_diff, g.red_rating_diff, g.blue_rating_diff,
      g.setup_ready, g.turn_due_ms, g.turn_due_revision,
      g.stand_ins, g.seat_changes, g.stakes,
      c.owner_id AS ctrl_owner_id, c.client_id AS ctrl_client_id,
      c.token_hash AS ctrl_token_hash, c.epoch AS ctrl_epoch
    FROM chess_multiplayer_games AS g
    LEFT JOIN chess_multiplayer_device_control AS c
      ON (c.owner_id = g.white_id OR c.owner_id = g.black_id
          OR c.owner_id = g.red_id OR c.owner_id = g.blue_id)
      AND c.deleted_at IS NULL
      AND c.client_id IS NOT NULL
      AND c.token_hash IS NOT NULL
      AND c.epoch > 0
    WHERE g.id = ${gameId}
      AND g.deleted_at IS NULL
      AND g.outcome = 'ongoing'
      AND g.revision = 0
      AND (${actorId} = g.white_id OR ${actorId} = g.black_id
           OR ${actorId} = g.red_id OR ${actorId} = g.blue_id)
      AND EXISTS (
        SELECT 1 FROM chess_multiplayer_players AS p
        WHERE p.game_id = g.id AND p.owner_id = ${actorId} AND p.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM friends_blocks AS b
        JOIN chess_multiplayer_players AS p
          ON p.game_id = g.id AND p.deleted_at IS NULL
        WHERE b.deleted_at IS NULL
          AND (
            (b.blocker_id = ${actorId} AND b.blocked_id = p.owner_id)
            OR (b.blocker_id = p.owner_id AND b.blocked_id = ${actorId})
          )
      )`);
  const first = rows[0];
  if (first === undefined) return null;
  const game = gameFromGrantRow(first);
  if (game === null || !isOpening(game)) return null;
  return signMatchGrantToken({
    secret: ctx.secret,
    actorId,
    game,
    controls: controlsFromGrantRows(rows),
    nowMs: ctx.nowMs,
  });
}

export async function applyMatchSeedGrant(
  ctx: ApplyRoomSeedGrantCtx
): Promise<boolean> {
  if (!ctx.topic.startsWith(`${MATCH_ROOM_MODULE}:`)) return true;
  const result = await verifyAndSeedMatchRoomGrant({
    token: ctx.grant,
    secret: ctx.secret,
    topic: ctx.topic,
    actorId: ctx.actor.memberId,
    nowMs: ctx.nowMs,
    server: ctx.server,
  });
  return result.ok;
}

export function reseedEmptyMatchRoom(
  rooms: RoomServicePort
): (ctx: RoomAdmittedCtx) => Promise<void> {
  return async ({ db, topic }) => {
    if (!topic.startsWith(`${MATCH_ROOM_MODULE}:`)) return;
    const gameId = topic.slice(MATCH_ROOM_MODULE.length + 1);
    const games = new MultiplayerGameRepository(db);
    const saved = await games.byId(gameId);
    if (saved === null || saved.outcome !== 'ongoing') return;
    const controls = await readStandaloneSeatControls(
      db,
      multiplayerPeople(saved)
    );
    const payload =
      controls.length === 0
        ? MultiplayerGameChanged(saved)
        : SeedMatchRoom({ game: saved, controls });
    const seeded = await rooms.send(
      matchRoomTopic(saved.id),
      `match:${saved.id}:initial`,
      payload,
      { mayBegin: true }
    );
    if (seeded.ok && seeded.isFirst === true) {
      await emptyMatchRoomIfOver({ rooms, games }, saved.id);
    }
  };
}

export function registerMatchRoomConsumers(
  registry: OutboxConsumerRegistry,
  rooms: RoomServicePort
): void {
  registry.register(
    defineOutboxPassOn({
      id: 'chess.match-room-state',
      on: MultiplayerGameChanged,
      passOn: async (ctx, game) => {
        await tellMatchRoom(rooms, ctx, game);
      },
    })
  );
  registry.register(matchRoomSeatControlConsumer(rooms));
  registry.register(endSpaceSearchesConsumer);
  registry.register(matchRoomMembershipConsumer(rooms));
}
