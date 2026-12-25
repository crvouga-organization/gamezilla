import type { CompanionTasks } from '@platform/turn-game-shared/game-companion';
import type {
  BotDifficulty,
  GameBots,
} from '@platform/turn-game-shared/game-rules';

type BotRequest = {
  position: string;
  strength: BotDifficulty;
  hand: string | null;
  random: () => number;
};
type Search = (
  request: BotRequest,
  done: (move: string | null) => void
) => (() => void) | null;

export class ScheduledBots implements GameBots {
  readonly choose: GameBots['choose'];
  readonly difficulties: GameBots['difficulties'];
  readonly delayMs: GameBots['delayMs'];
  constructor(
    bots: GameBots,
    readonly search: Search
  ) {
    this.choose = bots.choose;
    this.difficulties = bots.difficulties;
    this.delayMs = bots.delayMs;
  }
}

export function scheduledReplies(
  bots: GameBots,
  reply: CompanionTasks['reply']
) {
  return new ScheduledBots(bots, ({ position, strength, random }, done) =>
    reply(position, strength, random, done)
  );
}
