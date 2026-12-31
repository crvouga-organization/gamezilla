import { present } from '@platform/assert-shared/present';
import type { GameSide, GameWinner } from './game-rules';

export function declaredWinners(
  named: readonly string[],
  sides: readonly GameSide[]
): readonly GameSide[] {
  const winners = sides.filter((side) => named.includes(side));
  if (winners.length !== named.length || new Set(named).size !== named.length)
    return [];
  return winners;
}

export function plainWinner(
  winner: GameWinner,
  sides: readonly GameSide[]
): GameWinner {
  if (winner === 'draw') return winner;
  const winners = declaredWinners(
    typeof winner === 'string' ? [winner] : winner,
    sides
  );
  if (winners.length === 0)
    throw new Error('A result names only seats of the game, at least one');
  if (winners.length === sides.length) return 'draw';
  return winners.length === 1 ? present(winners[0], 'winners[0]') : winners;
}

export function winningSides(
  winner: GameWinner,
  sides: readonly GameSide[]
): readonly GameSide[] {
  const plain = plainWinner(winner, sides);
  if (plain === 'draw') return sides;
  return typeof plain === 'string' ? [plain] : plain;
}
