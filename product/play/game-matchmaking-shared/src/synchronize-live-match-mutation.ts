import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import { readOwnedGameAhead } from './game-search-reads';
import { endMultiplayerGame, type MultiplayerGame } from './game-state';
import { runLiveMatchCommand } from './live-match-command';
import { matchRoomGame, matchRoomTopic } from './match-room';
import type { MultiplayerRating } from './multiplayer-rating';

export function hasForwardRoomProgress(
  stored: MultiplayerGame,
  accepted: MultiplayerGame
): boolean {
  if (accepted.id !== stored.id || accepted.revision < stored.revision)
    return false;
  if (accepted.outcome !== stored.outcome) return true;
  if (accepted.revision > stored.revision) return true;
  return accepted.fen !== stored.fen || accepted.pgn !== stored.pgn;
}

function sameAbort(
  current: ReturnType<typeof matchRoomGame>,
  accepted: MultiplayerGame
) {
  return (
    current?.id === accepted.id &&
    current.revision === accepted.revision &&
    current.outcome === 'aborted' &&
    current.reason === 'abort' &&
    current.fen === accepted.fen &&
    current.pgn === accepted.pgn
  );
}

async function confirmedProgress(
  stored: MultiplayerGame,
  accepted: MultiplayerGame,
  env: MutationEnv
) {
  if (hasForwardRoomProgress(stored, accepted)) return accepted;
  if (
    accepted.id !== stored.id ||
    accepted.revision >= stored.revision ||
    accepted.outcome !== 'aborted' ||
    accepted.reason !== 'abort' ||
    !env.rooms ||
    !env.turnGames
  )
    return null;
  const current = matchRoomGame(
    await env.rooms.read(matchRoomTopic(stored.id))
  );
  if (!sameAbort(current, accepted)) return null;
  return endMultiplayerGame(stored, 'aborted', 'abort');
}

export async function synchronizeLockedLiveMatch(
  repository: MultiplayerGameRepository,
  stored: MultiplayerGame,
  env: MutationEnv,
  {
    nowMs,
    requestId,
    prelockedRatings,
  }: {
    nowMs: number;
    requestId: string;
    prelockedRatings?: ReadonlyMap<string, MultiplayerRating> | undefined;
  }
): Promise<MultiplayerGame> {
  if (stored.outcome !== 'ongoing') return stored;
  if (!env.rooms)
    throw new Error(
      'match projection requires the injected server room service'
    );
  const accepted = await runLiveMatchCommand(
    { rooms: env.rooms, games: repository },
    stored,
    { actorId: env.actorId, kind: 'sync' },
    requestId
  );
  if (accepted === null) return stored;
  if (env.turnGames !== undefined) {
    const rules = findPositionRules(env.turnGames, stored.fen);
    if (
      rules === undefined ||
      findPositionRules(env.turnGames, accepted.fen) !== rules
    )
      return stored;
  }
  const progress = await confirmedProgress(stored, accepted, env);
  if (!progress) return stored;
  return repository.save(stored, progress, nowMs, {
    server: true,
    decidedInRoom: true,
    publish: env,
    ...(prelockedRatings === undefined ? {} : { prelockedRatings }),
  });
}

export const synchronizeLiveMatchMutation = defineMutation({
  name: 'synchronizeLiveMatch',
  startedByApp: true,
  sealsAtWrite: true,
  requiresOnline: true,
  args: z.object({ gameId: z.string().min(1), requestId: z.string().min(1) }),
  readAhead(tx, args, auth) {
    if (auth === undefined) return;
    void readOwnedGameAhead(tx, args.gameId, auth.actorId).catch(
      () => undefined
    );
  },
  async run(ctx, args) {
    const nowMs = ctx.env.serverNow?.().getTime();
    if (nowMs === undefined) return;
    if (ctx.env.rooms === undefined)
      throw new Error(
        'match projection requires the injected server room service'
      );
    const repository = new MultiplayerGameRepository(ctx.tx);
    const { game: stored, prelockedRatings } =
      await repository.ownedWithRatings(args.gameId, ctx.env.actorId, nowMs);
    await synchronizeLockedLiveMatch(repository, stored, ctx.env, {
      nowMs,
      requestId: args.requestId,
      prelockedRatings,
    });
  },
});
