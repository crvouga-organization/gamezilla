import { gameRulePackages } from '@product/scenario-catalog-harness/game-rule-packages';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { gameFamily } from '@platform/turn-game-shared/game-rules';

export function rulesPackages(
  rules: Pick<GameRules, 'id' | 'family'>
): readonly string[] {
  const family = gameFamily(rules);
  return gameRulePackages(family);
}
