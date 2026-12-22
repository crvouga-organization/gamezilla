import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  GAME_SIDES,
  type GameSide,
  type GameWinner,
  plainWinner,
} from '@pkgs/turn-game-shared-ts/game-rules';

const VICTORIES = [
  ...GAME_SIDES,
  'white,black',
  'white,red',
  'white,blue',
  'black,red',
  'black,blue',
  'red,blue',
  'white,black,red',
  'white,black,blue',
  'white,red,blue',
  'black,red,blue',
] as const;

export const FINISHED_OUTCOMES = [...VICTORIES, 'draw'] as const;

export type FinishedOutcome = (typeof FINISHED_OUTCOMES)[number];

export function winnersOf(outcome: string): readonly GameSide[] {
  const victory = VICTORIES.find((each) => each === outcome);
  const named = victory?.split(',') ?? [];
  return GAME_SIDES.filter((side) => named.includes(side));
}

export function outcomesWonBy(side: GameSide): readonly FinishedOutcome[] {
  return VICTORIES.filter((victory) => winnersOf(victory).includes(side));
}

export function outcomeFits(
  outcome: string,
  sides: readonly GameSide[]
): boolean {
  const winners = winnersOf(outcome);
  if (winners.length === 0) return true;
  return (
    winners.length < sides.length &&
    winners.every((side) => sides.includes(side))
  );
}

export function matchedOutcome(
  winner: GameWinner,
  sides: readonly GameSide[]
): FinishedOutcome {
  const plain = plainWinner(winner, sides);
  const named = typeof plain === 'string' ? plain : plain.join(',');
  return present(
    FINISHED_OUTCOMES.find(
      (outcome) => outcome === named && outcomeFits(outcome, sides)
    ),
    'a finished outcome for the seats of the game'
  );
}
