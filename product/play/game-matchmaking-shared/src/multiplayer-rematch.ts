import { present } from '@platform/assert-shared/present';
import { readCurrent } from '@platform/matchmaking-sql-shared/search-read';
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

async function currentGameOf(tx: SqlTx, ownerId: string) {
  const rows = await tx.query(sql<{ game_id: string | null }>`SELECT game_id
    FROM chess_multiplayer_players WHERE owner_id = ${ownerId} AND deleted_at IS NULL`);
  return rows[0]?.game_id ?? null;
}

async function looking(tx: SqlTx, ownerId: string, nowMs: number) {
  return (await readCurrent(tx, ownerId, nowMs))?.result?.status === 'waiting';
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
  people: { readonly actorId: string; readonly nowMs: number }
): Promise<void> {
  for (const person of multiplayerPeople(game)) {
    if (await looking(tx, person, people.nowMs))
      refuse(
        person === people.actorId
          ? 'CHESS_ALREADY_LOOKING'
          : 'CHESS_OPPONENT_LOOKING',
        person === people.actorId
          ? 'You are already looking for an opponent.'
          : 'Your multiplayer opponent is already looking for an opponent.'
      );
    if ((await currentGameOf(tx, person)) !== game.id)
      refuse(
        person === people.actorId
          ? 'CHESS_REMATCH_ENDED'
          : 'CHESS_OPPONENT_PLAYING',
        person === people.actorId
          ? 'The multiplayer rematch offer has ended.'
          : 'Your multiplayer opponent is already playing another multiplayer game.'
      );
  }
}

async function requireMatchedGamesLeft(
  ctx: MutationCtx,
  game: MultiplayerGame,
  nowMs: number
): Promise<void> {
  const games = new MultiplayerGameRepository(ctx.tx);
  await requireMatchedGameAllowanceInMutation(ctx, (sinceMs) =>
    games.begunAt(ctx.env.actorId, sinceMs)
  );
  for (const person of multiplayerPeople(game)) {
    if (person === ctx.env.actorId) continue;
    const left = await otherPersonHasMatchedGameLeft(ctx.tx, {
      id: person,
      startsSince: (sinceMs) => games.begunAt(person, sinceMs),
      nowMs,
    });
    if (!left)
      refuse(
        'CHESS_OPPONENT_NO_MATCHED_GAMES_LEFT',
        'Your multiplayer opponent cannot start another matched game today.'
      );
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
  await requireNobodyBlocked(ctx.tx, game);
  await requireBothFree(ctx.tx, game, { actorId, nowMs });
  await requireMatchedGamesLeft(ctx, game, nowMs);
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
