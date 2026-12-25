import {
  type GamePositionRules,
  isTurnRules,
  type RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { decodeTurnTimes } from '@product/game-matchmaking-shared/multiplayer-clock';

type StoredGame = Pick<
  MultiplayerGame,
  'id' | 'fen' | 'pgn' | 'revision' | 'turn_times' | 'outcome'
>;

export function finishedTurnTimes(
  game: Pick<StoredGame, 'revision' | 'turn_times'>,
  moveCount: number
) {
  return moveCount <= game.revision
    ? decodeTurnTimes(game.turn_times, moveCount)
    : undefined;
}

export type HistoryReplay<T extends StoredGame> = {
  game: T;
  moves: readonly RecordedMove[];
  turnTimes: ReturnType<typeof finishedTurnTimes>;
};

function replayTimes(
  old: HistoryReplay<StoredGame> | undefined,
  game: StoredGame,
  moveCount: number
) {
  if (
    old &&
    old.moves.length === moveCount &&
    old.game.revision === game.revision &&
    old.game.turn_times === game.turn_times
  )
    return old.turnTimes;
  return finishedTurnTimes(game, moveCount);
}

// Pagination replaces SQL row objects. Retain only the last page's decoded
// moves, and always pair them with the latest metadata and clock readings.
export function historyReplays<T extends StoredGame>() {
  let previous = new Map<string, HistoryReplay<T>>();
  let previousRules: GamePositionRules | undefined;
  return (matches: readonly T[], rules: GamePositionRules) => {
    const next = new Map<string, HistoryReplay<T>>();
    const turns = isTurnRules(rules) ? rules : undefined;
    for (const game of matches) {
      if (game.outcome === 'ongoing') continue;
      const old = previousRules === rules ? previous.get(game.id) : undefined;
      const sameBoard = old?.game.fen === game.fen;
      if (!sameBoard && !rules.recognizes(game.fen)) continue;
      const moves =
        sameBoard && old.game.pgn === game.pgn
          ? old.moves
          : (turns?.moves(game.fen, game.pgn, []) ?? []);
      const turnTimes = replayTimes(old, game, moves.length);
      next.set(game.id, { game, moves, turnTimes });
    }
    previous = next;
    previousRules = rules;
    return next;
  };
}
