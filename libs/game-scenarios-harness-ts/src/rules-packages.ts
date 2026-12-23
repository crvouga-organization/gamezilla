import type { GameRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { gameFamily } from '@pkgs/turn-game-shared-ts/game-rules';

const SPREAD_OVER: Readonly<Record<string, readonly string[]>> = {
  chess: [
    'libs/chess-game-shared-ts',
    'libs/chess-rules-shared-ts',
    'pkgs/chess-rules-shared-ts',
  ],
};

export function rulesPackages(
  rules: Pick<GameRules, 'id' | 'family'>
): readonly string[] {
  const family = gameFamily(rules);
  return SPREAD_OVER[family] ?? [`libs/${family}-shared-ts`];
}
