import { present } from '@platform/assert-shared/present';
import { moveUci } from '@product/chess-companion-shared/engine-move-code';
import { EngineSearch } from '@product/chess-companion-shared/engine-search';
import type { ChessReviewMove } from '@product/chess-companion-shared/game-review';
import { chooseChessBotMove } from '@product/chess-match-shared/chess-bots';
import { Chess } from 'chess.js';

const LONGEST_PLIES = 100;
const DEEP_NODES = 24_000;
const DEEP_PLY = 14;

type Random = () => number;
type Player = (position: string, random: Random) => string;

function level(difficulty: 'easy' | 'medium' | 'hard'): Player {
  return (position, random) =>
    present(
      chooseChessBotMove(position, difficulty, random),
      'a computer moves while the game goes on'
    );
}

const deep: Player = (position) =>
  moveUci(
    present(
      new EngineSearch(position).best({
        depth: DEEP_PLY,
        nodes: DEEP_NODES,
        without: 0,
      }),
      'the deep search finds a move'
    ).move
  );

const PLAYERS = {
  easy: level('easy'),
  medium: level('medium'),
  hard: level('hard'),
  deep,
  helped: (position, random) =>
    (random() < 0.5 ? level('hard') : level('easy'))(position, random),
} as const satisfies Record<string, Player>;

export type ComputerPlayer = keyof typeof PLAYERS;

export function seededRandom(seed: number): Random {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

export function replay(san: readonly string[]): ChessReviewMove[] {
  const board = new Chess();
  return san.map((label) => {
    const move = board.move(label);
    return {
      uci: move.lan,
      san: move.san,
      before: move.before,
      after: move.after,
    };
  });
}

export function playComputers(
  white: ComputerPlayer,
  black: ComputerPlayer,
  opening: readonly string[],
  random: Random
): ChessReviewMove[] {
  const moves = replay(opening);
  const board = new Chess(moves.at(-1)?.after);
  for (let ply = moves.length; ply < LONGEST_PLIES; ply++) {
    if (board.isGameOver()) break;
    const player = PLAYERS[board.turn() === 'w' ? white : black];
    const move = board.move(player(board.fen(), random));
    moves.push({
      uci: move.lan,
      san: move.san,
      before: move.before,
      after: move.after,
    });
  }
  return moves;
}
