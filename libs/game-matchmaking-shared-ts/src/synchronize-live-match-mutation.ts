import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationEnv } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';
import { MultiplayerGameRepository } from './game-repository';
import type { MultiplayerGame } from './game-state';
import { runLiveMatchCommand } from './live-match-command';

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
    env.rooms,
    stored,
    { actorId: env.actorId, kind: 'sync' },
    requestId
  );
  return repository.save(stored, accepted, nowMs, {
    server: true,
    publish: env,
  });
}

export const synchronizeLiveMatchMutation = defineMutation({
  name: 'synchronizeLiveMatch',
  args: z.object({ gameId: z.string().min(1), requestId: z.string().min(1) }),
  async run(ctx, args) {
    const rooms = ctx.env.rooms;
    const nowMs = ctx.env.serverNow?.().getTime();
    if (rooms === undefined || nowMs === undefined)
      throw new Error(
        'match projection requires the injected server room service'
      );
    const repository = new MultiplayerGameRepository(ctx.tx);
    const found = await repository.byId(args.gameId);
    if (found === null) return;
    const stored = await repository.owned(found.id, found.white_id, nowMs);
    await synchronizeLockedLiveMatch(repository, stored, ctx.env, {
      nowMs,
      requestId: args.requestId,
    });
  },
});
