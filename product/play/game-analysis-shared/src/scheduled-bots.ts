import type { CompanionTasks } from '@platform/turn-game-shared/game-companion';
import type { GameBots } from '@platform/turn-game-shared/game-rules';

export function scheduledReplies(
  bots: GameBots,
  reply: CompanionTasks['reply']
): GameBots {
  return {
    ...bots,
    search: ({ position, strength, random }, done) =>
      reply(position, strength, random, done),
  };
}
