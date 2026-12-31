import { present } from '@platform/assert-shared/present';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import {
  gameSides,
  requireTurnGames,
} from '@platform/turn-game-shared/game-rules';
import {
  ledgerTimeMs,
  sqlWindowStartIso,
} from '@product/permissions-shared/ledger-time';
import {
  otherPersonHasMatchedGameLeft,
  requireMatchedGameAllowanceInMutation,
} from '@product/permissions-shared/matched-game-allowance';
import { requireInMutation } from '@product/permissions-shared/mutation-permission';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { rematchIdForGame } from './durable-names';
import { gameCommandArgs } from './game-command';
import { createMultiplayerGame } from './game-creation';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { isFinished, otherPerson } from './game-state';
import {
  type MultiplayerControlArgs,
  requireOwnedMultiplayerDeviceControl,
} from './multiplayer-device-control';
import {
  multiplayerPeople,
  multiplayerSides,
  multiplayerVotes,
  rotatedSeatOwners,
} from './multiplayer-roster';
import { synchronizeLockedLiveMatch } from './synchronize-live-match-mutation';

type RematchAnswer = 'offer' | 'accept' | 'decline';

async function currentGamesIn(
  tx: SqlTx,
  owners: readonly string[]
): Promise<ReadonlyMap<string, string | null>> {
  const rows = await tx.query(sql<{ owner_id: string; game_id: string | null }>`
    SELECT owner_id, game_id FROM chess_multiplayer_players
    WHERE owner_id IN (${join(owners)}) AND deleted_at IS NULL`);
  return new Map(rows.map((row) => [row.owner_id, row.game_id]));
}

async function lookingOwnersIn(
  tx: SqlTx,
  owners: readonly string[]
): Promise<ReadonlySet<string>> {
  const rows = await tx.query(sql<{ owner_id: string }>`
    SELECT w.owner_id
    FROM matchmaking_waiting AS w
    JOIN matchmaking_owners AS o ON o.id = w.owner_id AND w.id = o.current_id
    LEFT JOIN matchmaking_matched AS m ON m.id = w.id AND m.deleted_at IS NULL
    WHERE w.owner_id IN (${join(owners)}) AND w.deleted_at IS NULL AND m.id IS NULL`);
  return new Set(rows.map((row) => row.owner_id));
}

function refuse(code: string, message: string): never {
  throw new MutationError(code, message);
}

function requireOver(game: MultiplayerGame): void {
  if (game.outcome === 'aborted')
    refuse(
      'CHESS_NO_REMATCH_AFTER_ABORT',
      'An aborted multiplayer game has no multiplayer rematch.'
    );
  if (!isFinished(game.outcome))
    refuse('CHESS_GAME_NOT_OVER', 'The multiplayer game is not over yet.');
}

function requireWaitingOffer(game: MultiplayerGame, actorId: string): void {
  if (game.rematch_offer_by === actorId)
    refuse(
      'CHESS_OWN_REMATCH_OFFER',
      'Only your multiplayer opponent may answer your multiplayer rematch offer.'
    );
  if (
    !game.rematch_offer_by ||
    !multiplayerPeople(game).includes(game.rematch_offer_by)
  )
    refuse('CHESS_REMATCH_ENDED', 'The multiplayer rematch offer has ended.');
}

async function requireNobodyBlocked(
  tx: SqlTx,
  game: MultiplayerGame
): Promise<void> {
  const people = join([...multiplayerPeople(game)]);
  const blocks = await tx.query(sql<{ blocker_id: string }>`
    SELECT blocker_id FROM friends_blocks WHERE deleted_at IS NULL
      AND blocker_id IN (${people}) AND blocked_id IN (${people})`);
  if (blocks.length > 0)
    refuse('CHESS_REMATCH_ENDED', 'The multiplayer rematch offer has ended.');
}

async function requireBothFree(
  tx: SqlTx,
  game: MultiplayerGame,
  actorId: string
): Promise<void> {
  const people = multiplayerPeople(game);
  const [lookingOwners, currentGames] = await Promise.all([
    lookingOwnersIn(tx, people),
    currentGamesIn(tx, people),
  ]);
  for (const person of people) {
    if (lookingOwners.has(person))
      refuse(
        person === actorId ? 'CHESS_ALREADY_LOOKING' : 'CHESS_OPPONENT_LOOKING',
        person === actorId
          ? 'You are already looking for an opponent.'
          : 'Your multiplayer opponent is already looking for an opponent.'
      );
    if ((currentGames.get(person) ?? null) !== game.id)
      refuse(
        person === actorId ? 'CHESS_REMATCH_ENDED' : 'CHESS_OPPONENT_PLAYING',
        person === actorId
          ? 'The multiplayer rematch offer has ended.'
          : 'Your multiplayer opponent is already playing another multiplayer game.'
      );
  }
}

type BegunSeatRow = {
  readonly created_at: unknown;
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id: string | null;
  readonly blue_id: string | null;
};

function recordBegunSeats(
  byOwner: ReadonlyMap<string, unknown[]>,
  row: BegunSeatRow
): void {
  const seats = new Set([row.white_id, row.black_id, row.red_id, row.blue_id]);
  for (const seat of seats) {
    if (seat !== null) byOwner.get(seat)?.push(row.created_at);
  }
}

async function begunAtMany(
  tx: SqlTx,
  ownerIds: readonly string[],
  sinceMs: number
): Promise<ReadonlyMap<string, readonly unknown[]>> {
  const unique: readonly string[] = [...new Set(ownerIds)];
  const byOwner = new Map<string, unknown[]>(unique.map((id) => [id, []]));
  if (unique.length === 0) return byOwner;
  const rows = await tx.query(sql<BegunSeatRow>`
    SELECT created_at, white_id, black_id, red_id, blue_id FROM chess_multiplayer_games
    WHERE (white_id IN (${join(unique)}) OR black_id IN (${join(unique)})
      OR red_id IN (${join(unique)}) OR blue_id IN (${join(unique)}))
      AND outcome <> 'aborted' AND deleted_at IS NULL
      AND created_at >= ${sqlWindowStartIso(sinceMs)}`);
  for (const row of rows) recordBegunSeats(byOwner, row);
  return byOwner;
}

function utcDayStartMs(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

async function requireMatchedGamesLeft(
  ctx: MutationCtx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  const people = multiplayerPeople(game);
  const opponents = people.filter((person) => person !== ctx.env.actorId);
  const games = new MultiplayerGameRepository(ctx.tx);
  const prefetchedSinceMs = utcDayStartMs(nowMs);
  const startedByOwnerP = begunAtMany(ctx.tx, people, prefetchedSinceMs);
  const startsFor = (ownerId: string) => async (sinceMs: number) => {
    if (sinceMs < prefetchedSinceMs) return games.begunAt(ownerId, sinceMs);
    const rows = await startedByOwnerP;
    return (rows.get(ownerId) ?? []).filter((at) => {
      const ms = ledgerTimeMs(at);
      return !Number.isFinite(ms) || ms >= sinceMs;
    });
  };
  const [actorOutcome, ...opponentOutcomes] = await Promise.allSettled([
    requireMatchedGameAllowanceInMutation(ctx, startsFor(ctx.env.actorId)),
    ...opponents.map((person) =>
      otherPersonHasMatchedGameLeft(ctx.tx, {
        id: person,
        startsSince: startsFor(person),
        nowMs,
      })
    ),
  ]);
  if (actorOutcome.status === 'rejected') throw actorOutcome.reason;
  for (const outcome of opponentOutcomes) {
    if (outcome.status === 'rejected') throw outcome.reason;
    if (!outcome.value)
      refuse(
        'CHESS_OPPONENT_NO_MATCHED_GAMES_LEFT',
        'Your multiplayer opponent cannot start another matched game today.'
      );
  }
}

async function requireRematchAllowed(
  ctx: MutationCtx,
  game: MultiplayerGame,
  args: { readonly actorId: string; readonly nowMs: number }
): Promise<void> {
  const [blocked, availability, allowance] = await Promise.allSettled([
    requireNobodyBlocked(ctx.tx, game),
    requireBothFree(ctx.tx, game, args.actorId),
    requireMatchedGamesLeft(ctx, game, args.nowMs),
  ]);
  for (const outcome of [blocked, availability, allowance]) {
    if (outcome.status === 'rejected') throw outcome.reason;
  }
}

async function startRematch(
  ctx: MutationCtx,
  game: MultiplayerGame,
  nowMs: number
): Promise<MultiplayerGame> {
  const rules = requireTurnGames(ctx.env);
  if (!rules.offers(rules.forPosition(game.fen).id, 'matchmaking'))
    throw new MutationError(
      'CHESS_TIME_CONTROL_NOT_OFFERED',
      'The game no longer offers finding an opponent.'
    );
  const seats = gameSides(rules.forPosition(game.fen));
  await createMultiplayerGame(
    ctx.tx,
    {
      id: rematchIdForGame(game.id),
      ...rotatedSeatOwners(game, seats),
      timeControl: game.time_control ?? '',
      stakes: game.stakes ?? null,
      rematchOf: game.id,
      nowMs,
      ...(ctx.env.serverNow === undefined
        ? {}
        : { serverNow: ctx.env.serverNow }),
      createId: ctx.env.createId,
      ...(rules.forPosition(game.fen).configuration === undefined
        ? {}
        : {
            initialPosition: present(
              rules.forPosition(game.fen).configuration,
              'rules .forPosition(game.fen) .configuration'
            ).restart(game.fen),
          }),
    },
    rules
  );
  return { ...game, rematch_offer_by: '', rematch_votes: null };
}

async function decideRematch(
  ctx: MutationCtx,
  game: MultiplayerGame,
  answer: RematchAnswer,
  nowMs: number
): Promise<MultiplayerGame> {
  const actorId = ctx.env.actorId;
  if (answer === 'offer') requireOver(game);
  else if (!isFinished(game.outcome)) requireOver(game);
  else requireWaitingOffer(game, actorId);
  if (answer === 'decline')
    return { ...game, rematch_offer_by: '', rematch_votes: null };
  await requireRematchAllowed(ctx, game, { actorId, nowMs });
  if (multiplayerSides(game).length > 2) {
    const prior = game.rematch_offer_by
      ? multiplayerVotes(game, game.rematch_votes)
      : [];
    const votes = [...new Set([...prior, actorId])];
    if (multiplayerPeople(game).every((person) => votes.includes(person)))
      return startRematch(ctx, game, nowMs);
    return {
      ...game,
      rematch_offer_by: game.rematch_offer_by || actorId,
      rematch_votes: JSON.stringify(votes),
    };
  }
  if (
    answer === 'accept' ||
    game.rematch_offer_by === otherPerson(game, actorId)
  )
    return startRematch(ctx, game, nowMs);
  return { ...game, rematch_offer_by: actorId };
}

async function answerRematch(
  ctx: MutationCtx,
  args: MultiplayerControlArgs & {
    readonly gameId: string;
    readonly requestId: string;
    readonly answer: RematchAnswer;
  }
): Promise<void> {
  await requireInMutation(ctx, PERMISSION.gameMultiplayerPlay);
  const serverNow = ctx.env.serverNow;
  if (serverNow === undefined) return;
  const nowMs = serverNow().getTime();
  const repository = new MultiplayerGameRepository(ctx.tx);
  let game = await repository.owned(args.gameId, ctx.env.actorId, nowMs);
  await requireOwnedMultiplayerDeviceControl(ctx, args);
  if (
    game.outcome === 'ongoing' &&
    requireTurnGames(ctx.env).simulation(
      requireTurnGames(ctx.env).forPosition(game.fen).id
    ) !== undefined
  ) {
    game = await synchronizeLockedLiveMatch(repository, game, ctx.env, {
      nowMs,
      requestId: `rematch:${args.requestId}`,
    });
  }
  const next = await decideRematch(ctx, game, args.answer, nowMs);
  const changed =
    next.rematch_offer_by !== game.rematch_offer_by ||
    next.rematch_votes !== game.rematch_votes;
  await repository.save(
    game,
    changed ? { ...next, revision: game.revision + 1 } : next,
    nowMs,
    { server: true, publish: ctx.env }
  );
}

export const offerMultiplayerRematchMutation = defineMutation({
  name: 'offerMultiplayerRematch',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  run: (ctx, args) => answerRematch(ctx, { ...args, answer: 'offer' }),
});

export const acceptMultiplayerRematchMutation = defineMutation({
  name: 'acceptMultiplayerRematch',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  run: (ctx, args) => answerRematch(ctx, { ...args, answer: 'accept' }),
});

export const declineMultiplayerRematchMutation = defineMutation({
  name: 'declineMultiplayerRematch',
  requiresOnline: true,
  pendingUx: 'pending',
  args: gameCommandArgs,
  run: (ctx, args) => answerRematch(ctx, { ...args, answer: 'decline' }),
});
