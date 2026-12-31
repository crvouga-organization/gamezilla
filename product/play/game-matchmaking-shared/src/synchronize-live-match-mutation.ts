import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { runLiveMatchCommand } from './live-match-command';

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

export async function synchronizeLockedLiveMatch(
  repository: MultiplayerGameRepository,
  stored: MultiplayerGame,
  env: MutationEnv,
  { nowMs, requestId }: { nowMs: number; requestId: string }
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
  if (accepted === null || !hasForwardRoomProgress(stored, accepted))
    return stored;
  if (env.turnGames !== undefined) {
    const rules = findPositionRules(env.turnGames, stored.fen);
    if (
      rules === undefined ||
      findPositionRules(env.turnGames, accepted.fen) !== rules
    )
      return stored;
  }
  return repository.save(stored, accepted, nowMs, {
    server: true,
    decidedInRoom: true,
    publish: env,
  });
}

export const synchronizeLiveMatchMutation = defineMutation({
  name: 'synchronizeLiveMatch',
  startedByApp: true,
  sealsAtWrite: true,
  requiresOnline: true,
  args: z.object({ gameId: z.string().min(1), requestId: z.string().min(1) }),
  async run(ctx, args) {
    const nowMs = ctx.env.serverNow?.().getTime();
    if (nowMs === undefined) return;
    if (ctx.env.rooms === undefined)
      throw new Error(
        'match projection requires the injected server room service'
      );
    const repository = new MultiplayerGameRepository(ctx.tx);
    const stored = await repository.owned(args.gameId, ctx.env.actorId, nowMs);
    await synchronizeLockedLiveMatch(repository, stored, ctx.env, {
      nowMs,
      requestId: args.requestId,
    });
  },
});
