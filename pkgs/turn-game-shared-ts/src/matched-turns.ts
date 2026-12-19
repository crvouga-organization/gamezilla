import type { GameRules } from './game-rules';
export function rulesChooseTurn(rules: GameRules, position: string): boolean {
  return (
    (typeof rules.turnOrder === 'function'
      ? rules.turnOrder(position)
      : rules.turnOrder) === 'rules'
  );
}

export function assertMatchedTurns(rules: GameRules): void {
  const opening = rules.matchedInitial?.();
  if (opening !== undefined) {
    if (
      !rules.recognizes(opening) ||
      rules.hands?.commit?.sides(opening).length
    )
      throw new Error(
        `${rules.id}: matched opening must be playable without commitments`
      );
    return;
  }
  if (rulesChooseTurn(rules, rules.initial()))
    throw new Error(
      `${rules.id}: matched games rotate turns (their abort window and first-move clock count one move per side) — a game whose rules name the next side is offered in game sessions`
    );
  if (rules.hands?.commit !== undefined)
    throw new Error(
      `${rules.id}: private commitments are offered in game sessions — matched games hold no commitment phase`
    );
}
