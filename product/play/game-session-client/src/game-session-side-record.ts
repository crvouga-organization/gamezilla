import type { GameSessionSide } from '@product/game-session-shared/game-session-state';

export function sideRecord<Value>(
  valueOf: (side: GameSessionSide) => Value
): Record<GameSessionSide, Value> {
  return {
    white: valueOf('white'),
    black: valueOf('black'),
    red: valueOf('red'),
    blue: valueOf('blue'),
  };
}
