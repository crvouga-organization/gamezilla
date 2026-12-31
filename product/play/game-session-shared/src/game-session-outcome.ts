import { present } from '@platform/assert-shared/present';
import {
  GAME_SIDES,
  type GameSide,
  type GameWinner,
  plainWinner,
} from '@platform/turn-game-shared/game-rules';
import type { GameSession, GameSessionSide } from './game-session-state';

export function gameSessionOutcome(
  winner: GameWinner,
  reason: string,
  sides: readonly GameSide[]
): GameSession['outcome'] {
  const plain = plainWinner(winner, sides);
  if (plain === 'draw') return 'draw';
  if (typeof plain === 'string') return `${plain} wins by ${reason}`;
  const named = `${plain.slice(0, -1).join(', ')} and ${present(plain.at(-1), 'plain.at(-1)')}`;
  return `${named} win by ${reason}`;
}

const SINGLE = /^(white|black|red|blue) wins\b/;
const JOINT =
  /^((?:white|black|red|blue)(?:, (?:white|black|red|blue))*) and (white|black|red|blue) win by /;

export function gameSessionWinners(
  game: Pick<GameSession, 'status' | 'outcome' | 'sides'>
): readonly GameSessionSide[] {
  if (game.status !== 'completed') return [];
  if (game.outcome === 'draw') return game.sides;
  const single = SINGLE.exec(game.outcome);
  if (single !== null)
    return [
      present(
        GAME_SIDES.find((side) => side === single[1]),
        'the single winner side'
      ),
    ];
  const joint = JOINT.exec(game.outcome);
  if (joint === null) return [];
  const named = [
    ...present(joint[1], 'joint[1]').split(', '),
    present(joint[2], 'joint[2]'),
  ];
  return game.sides.filter((side) => named.includes(side));
}

export const PARTICIPANT_WITHDREW = 'participant withdrew';

export function gameSessionEndedEarly(
  game: Pick<GameSession, 'status' | 'outcome' | 'outcomeReason' | 'sides'>
): boolean {
  if (game.status !== 'completed' || game.outcome !== 'draw') return false;
  return (
    game.outcomeReason === PARTICIPANT_WITHDREW ||
    (game.outcomeReason === 'timeout' && game.sides.length > 2)
  );
}

export function gameSessionOutcomeReason(outcome: string): string {
  const at = outcome.search(/ wins? by /);
  return at < 0 ? '' : outcome.slice(outcome.indexOf(' by ', at) + 4);
}
