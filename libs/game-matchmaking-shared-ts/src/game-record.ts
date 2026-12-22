import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  GAME_SIDES,
  type GameSide,
  type GameWinner,
  gameSides,
  plainWinner,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { isFinished, type MultiplayerGame } from './game-state';
import { timeControlOf } from './time-control';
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

export type GameRecordNames = {
  readonly white: string;
  readonly black: string;
  readonly red?: string;
  readonly blue?: string;
};
type RecordFields = Pick<
  MultiplayerGame,
  | 'fen'
  | 'pgn'
  | 'outcome'
  | 'winners'
  | 'reason'
  | 'time_control'
  | 'white_rating'
  | 'black_rating'
  | 'red_rating'
  | 'blue_rating'
  | 'red_id'
  | 'blue_id'
>;
export function gameRecord(
  game: RecordFields,
  names: GameRecordNames,
  rules: TurnGames
): string | null {
  if (!isFinished(game.outcome)) return null;
  const id = rules.forPosition(game.fen).id;
  const history = rules.capability(id, 'history');
  if (history === undefined)
    throw new Error(
      `${id}: a finished matched game's record needs history, yet the game offers matchmaking without it — define it with defineGame, which refuses that`
    );
  const winners = matchWinners(game);
  return history.record(game.fen, game.pgn, {
    participants: gameSides(rules.forPosition(game.fen)).map((side) => ({
      name: names[side] ?? side,
      rating: game[`${side}_rating`] ?? null,
    })),
    outcome: winners.length > 1 ? winners : game.outcome,
    reason: game.reason,
    timeControl: timeControlOf(game.time_control),
  });
}
