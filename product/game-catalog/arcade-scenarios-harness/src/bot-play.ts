import { assert } from '@platform/assert-shared/singleton';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';

export const BOT_LEVELS = ['easy', 'medium', 'hard'] as const;

export function botValue(
  { bots, timing: { tickRate } }: RegisteredSimulation,
  turn: {
    readonly state: unknown;
    readonly side: GameSide;
    readonly level: (typeof BOT_LEVELS)[number];
    readonly tick: number;
    readonly random: () => number;
  }
): unknown {
  assert.positive(tickRate, 'a match runs at a tick rate');
  const { state, side, level, tick, random } = turn;
  const deltaMs = 1000 / tickRate;
  return (
    bots?.input(state, side, level, {
      tick,
      deltaMs,
      elapsedMs: tick * deltaMs,
      random,
    }) ?? null
  );
}
