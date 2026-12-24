import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { gameFamily } from '@platform/turn-game-shared/game-rules';

const SPREAD_OVER: Readonly<Record<string, readonly string[]>> = {
  chess: [
    'product/games/chess/chess-game-shared',
    'product/games/chess/chess-match-shared',
    'product/games/chess/chess-rules-shared',
  ],
};

export function rulesPackages(
  rules: Pick<GameRules, 'id' | 'family'>
): readonly string[] {
  const family = gameFamily(rules);
  return SPREAD_OVER[family] ?? [`libs/${family}-shared-ts`];
}
