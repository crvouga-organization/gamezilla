import type { GameRules } from './game-rules';

export function rulesChooseTurn(rules: GameRules, position: string): boolean {
  return (
    (typeof rules.turnOrder === 'function'
      ? rules.turnOrder(position)
      : rules.turnOrder) === 'rules'
  );
}
