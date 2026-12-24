import {
  changeMultiplayerAvailability,
  MultiplayerAvailability,
} from '@product/game-matchmaking-upkeep-shared/multiplayer-availability';
import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';

export function createMultiplayerAvailabilityConsumer(rules: TurnGames) {
  return defineOutboxConsumer({
    id: 'chess.multiplayer-availability',
    on: MultiplayerAvailability,
    async handler(ctx, payload) {
      const ids = await changeMultiplayerAvailability(
        ctx.tx,
        {
          ...payload,
          nowMs: ctx.clock.now(),
          serverNow: () => new Date(ctx.clock.now()),
          createId: ctx.createId,
        },
        rules
      );
      return { notifyUserIds: ids };
    },
  });
}
