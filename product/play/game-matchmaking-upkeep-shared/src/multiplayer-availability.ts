import { createMessageNamespace } from '@platform/message-shared/message';
import { insertOutboxEvent } from '@platform/outbox-shared/outbox';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  pauseMultiplayerClock,
  resumeMultiplayerClock,
  settleMultiplayerClock,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import * as z from 'zod';

const availabilitySchema = z
  .object({ gameId: z.string().min(1), available: z.boolean() })
  .strict();
export const MultiplayerAvailability = createMessageNamespace(
  GAME_PLATFORM_NAMESPACE,
  'outbox'
)(
  'multiplayer-availability',
  (value): value is z.infer<typeof availabilitySchema> =>
    availabilitySchema.safeParse(value).success
);

export async function enqueueMultiplayerAvailability(
  tx: SqlTx,
  input: {
    readonly gameId: string;
    readonly available: boolean;
    readonly nowMs: number;
    readonly serverNow?: () => Date;
    readonly createId: () => string;
  }
): Promise<void> {
  await insertOutboxEvent(tx, {
    id: input.createId(),
    message: MultiplayerAvailability({
      gameId: input.gameId,
      available: input.available,
    }),
    nowIso: new Date(input.nowMs).toISOString(),
    ...(input.serverNow === undefined ? {} : { serverNow: input.serverNow }),
  });
}

export async function changeMultiplayerAvailability(
  tx: SqlTx,
  input: {
    readonly gameId: string;
    readonly available: boolean;
    readonly nowMs: number;
    readonly serverNow?: () => Date;
    readonly createId: () => string;
  },
  rules: TurnGames
): Promise<readonly string[]> {
  const repository = new MultiplayerGameRepository(tx);
  const found = await repository.byId(input.gameId);
  if (found === null)
    throw new Error('The shared multiplayer game is unavailable.');
  const stored = await repository.owned(
    input.gameId,
    found.white_id,
    input.nowMs
  );
  const game = settleMultiplayerClock(stored, input.nowMs, rules);
  if (
    game.outcome !== 'ongoing' ||
    input.available === (game.paused_at_ms === null)
  ) {
    if (game === stored) return [];
    await repository.save(stored, game, input.nowMs, {
      server: true,
      publish: input,
    });
    return multiplayerPeople(game);
  }
  await repository.save(
    stored,
    input.available
      ? resumeMultiplayerClock(game, input.nowMs)
      : pauseMultiplayerClock(game, input.nowMs),
    input.nowMs,
    { server: true, publish: input }
  );
  return multiplayerPeople(game);
}
