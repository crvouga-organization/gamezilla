import type {
  HarnessGame,
  TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { Side } from './cast';

export type GameOperation =
  | { readonly kind: 'move'; readonly by: Side; readonly ply: number }
  | { readonly kind: 'resign' | 'depart' | 'cancel'; readonly by: Side };

type GameStage = 'playing' | 'first won' | 'second won' | 'cancelled';
export type GameState = `${GameStage} after ${number}`;

const CREATOR: Side = 'first';
const MOVES_BEFORE_A_GAME_COUNTS = 2;

export function stageOf(state: GameState): GameStage {
  const [stage] = state.split(' after ');
  if (stage === 'first won' || stage === 'second won' || stage === 'cancelled')
    return stage;
  return 'playing';
}

export function movesIn(state: GameState): number {
  return Number(state.slice(state.lastIndexOf(' ') + 1));
}

export function sideToMove(state: GameState): Side {
  return movesIn(state) % 2 === 0 ? 'first' : 'second';
}

export function isCancelOffered(state: GameState): boolean {
  return movesIn(state) < MOVES_BEFORE_A_GAME_COUNTS;
}

function mayCancel(state: GameState, by: Side): boolean {
  return by === CREATOR || isCancelOffered(state);
}

export function gameAfter(
  lengthOfFirstSideVictory: number
): (state: GameState, operation: GameOperation) => readonly GameState[] {
  return (state, operation) => {
    if (stageOf(state) !== 'playing') return [state];
    const moves = movesIn(state);
    if (operation.kind === 'move') {
      if (operation.ply !== moves || operation.by !== sideToMove(state))
        return [state];
      return moves + 1 === lengthOfFirstSideVictory
        ? [`first won after ${moves + 1}`]
        : [`playing after ${moves + 1}`];
    }
    if (operation.kind === 'cancel')
      return mayCancel(state, operation.by)
        ? [`cancelled after ${moves}`]
        : [state];
    return operation.by === 'first'
      ? [`second won after ${moves}`]
      : [`first won after ${moves}`];
  };
}

export type PlayableGame = {
  readonly id: string;
  readonly label: string;
  readonly line: readonly string[];
  readonly refusedOpenings: readonly string[];
};

type LeftOutGame = {
  readonly id: string;
  readonly missing: string;
};

const TWO_SIDES = 2;

function takesTurns({
  turnOrder = 'rotation',
  initial,
}: TurnHarnessGame['shared']['turnGame']['rules']): boolean {
  const order =
    typeof turnOrder === 'function' ? turnOrder(initial()) : turnOrder;
  return order === 'rotation';
}

function missingFrom({ shared }: TurnHarnessGame): string | null {
  const { rules } = shared.turnGame;
  if ((rules.sides ?? []).length > TWO_SIDES)
    return 'it needs more than two people';
  if (rules.hands !== undefined)
    return 'its hands are dealt, so no recorded line fits every deal';
  if (shared.registration.rules.setup !== undefined)
    return 'each player first arranges a private setup, which starting a game here does not do';
  return takesTurns(rules)
    ? null
    : 'its rules decide whose turn it is, so turns cannot be predicted without them';
}

function enrolment(game: HarnessGame): PlayableGame | LeftOutGame {
  const { id } = game.shared;
  if (!isTurnHarnessGame(game))
    return { id, missing: 'it has no discrete turns' };
  const missing = missingFrom(game);
  if (missing !== null) return { id, missing };
  const { firstSideVictory, refusedOpenings } = game.fixtures;
  return {
    id,
    label: game.label,
    line: firstSideVictory,
    refusedOpenings: refusedOpenings.filter((move) => move !== ''),
  };
}

const ENROLMENTS = HARNESS_GAMES.map(enrolment);

export const PLAYABLE_GAMES: readonly PlayableGame[] = ENROLMENTS.filter(
  (enrolled) => 'line' in enrolled
);

export const PUZZLE_GAMES: readonly {
  readonly id: string;
  readonly label: string;
}[] = HARNESS_GAMES.filter(
  ({ shared }) => shared.registration.capabilities.puzzles !== undefined
).map(({ shared, label }) => ({ id: shared.id, label }));

export const LEFT_OUT_GAMES: readonly LeftOutGame[] = ENROLMENTS.filter(
  (enrolled) => 'missing' in enrolled
);
