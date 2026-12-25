import { gameRulePackages } from '@libs/scenario-catalog-harness-ts/game-rule-packages';
import type { GameRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { gameFamily } from '@pkgs/turn-game-shared-ts/game-rules';

export function rulesPackages(
  rules: Pick<GameRules, 'id' | 'family'>
): readonly string[] {
  const family = gameFamily(rules);
  return gameRulePackages(family);
}
