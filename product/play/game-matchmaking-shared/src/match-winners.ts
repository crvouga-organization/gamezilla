import { assert } from '@platform/assert-shared/singleton';
import {
  GAME_SIDES,
  type GameSide,
  type GameWinner,
} from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import type { MultiplayerGame } from './game-state';

export type MatchEnding = {
  readonly outcome: string;
  readonly winners?: string | null | undefined;
};

export function matchedResult(
  winner: GameWinner | null,
  sides: readonly GameSide[]
): Pick<MultiplayerGame, 'outcome' | 'winners'> {
  if (winner === null) return { outcome: 'ongoing', winners: null };
  const plain = plainWinner(winner, sides);
  if (typeof plain === 'string') return { outcome: plain, winners: null };
  assert.ok(plain.length > 1, 'a shared win names at least two sides');
  return { outcome: 'draw', winners: plain.join(',') };
}

export function matchWinners(ending: MatchEnding): readonly GameSide[] {
  if (ending.outcome !== 'draw')
    return GAME_SIDES.filter((side) => side === ending.outcome);
  const named = (ending.winners ?? '').split(',');
  return GAME_SIDES.filter((side) => named.includes(side));
}

export function matchDrawn(ending: MatchEnding): boolean {
  return ending.outcome === 'draw' && matchWinners(ending).length === 0;
}
