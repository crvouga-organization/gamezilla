import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { gameFamily } from '@platform/turn-game-shared/game-rules';

const SPREAD_OVER: Readonly<Record<string, readonly string[]>> = {
  chess: [
    'product/chess-game-shared',
    'product/chess-rules-shared',
    'platform/chess-rules-shared',
  ],
};

export function rulesPackages(
  rules: Pick<GameRules, 'id' | 'family'>
): readonly string[] {
  const family = gameFamily(rules);
  return SPREAD_OVER[family] ?? [`product/${family}-shared`];
}
