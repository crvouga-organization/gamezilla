import { assert } from '@platform/assert-shared/singleton';
import type { PracticeLadder } from '@platform/turn-game-shared/game-companion';
import {
  evaluatePosition,
  PIECE_WORTH,
} from '@product/chess-companion-shared/engine-evaluate';
import {
  MOVE_FLAG,
  moveFlag,
  moveFrom,
  moveTo,
  moveUci,
} from '@product/chess-companion-shared/engine-move-code';
import {
  hasLegalMove,
  isCapture,
  pseudoMoves,
} from '@product/chess-companion-shared/engine-moves';
import {
  at,
  BISHOP,
  KNIGHT,
} from '@product/chess-companion-shared/engine-piece';
import { EnginePosition } from '@product/chess-companion-shared/engine-position';
import {
  EngineSearch,
  isMateScore,
} from '@product/chess-companion-shared/engine-search';
import { CHESS_BOT_LIMITS } from './chess-bots';

export const levels = [
  { key: 'first', rating: 800 },
  { key: 'learner', rating: 930 },
  { key: 'casual', rating: 1080 },
  { key: 'steady', rating: 1120 },
  { key: 'sharp', rating: 1250 },
  { key: 'skilled', rating: 1270 },
  { key: 'advanced', rating: 1330 },
  { key: 'summit', rating: 1390 },
] as const satisfies PracticeLadder<string>;

export type Level = (typeof levels)[number]['key'];
export type Opponent = 'ellis' | 'kit' | 'rue';

const strength = {
  first: { risk: 0.18, spread: 60 },
  learner: { risk: 0.37, spread: 50 },
  casual: { risk: 0.62, spread: 36 },
  steady: { risk: 0.92, spread: 20 },
  sharp: { depth: 1, nodes: 240 },
  skilled: { depth: 2, nodes: 520 },
  advanced: { depth: 3, nodes: 1250 },
  summit: CHESS_BOT_LIMITS.hard,
};

function preference(
  board: EnginePosition,
  move: number,
  capture: boolean,
  opponent: Opponent
) {
  if (opponent === 'kit')
    return (board.inCheck() ? 38 : 0) + (capture ? 18 : 0);
  if (opponent === 'ellis') return 0;
  return development(board, move, capture);
}

function development(board: EnginePosition, move: number, capture: boolean) {
  if (moveFlag(move) === MOVE_FLAG.castle) return 50;
  const piece = Math.abs(at(board.squares, moveTo(move)));
  const home = board.side === 1 ? 7 : 0;
  const develops =
    (piece === KNIGHT || piece === BISHOP) && moveFrom(move) >> 4 === home;
  return (develops ? 28 : 0) + (capture ? 0 : 16);
}

function exposed(board: EnginePosition) {
  let loss = 0;
  for (const reply of pseudoMoves(board, true)) {
    const victim = Math.abs(at(board.squares, moveTo(reply)));
    if (at(PIECE_WORTH, victim) <= loss || !board.make(reply)) continue;
    loss = at(PIECE_WORTH, victim);
    board.unmake();
  }
  return loss;
}

function shallow(
  board: EnginePosition,
  { risk, spread }: { risk: number; spread: number },
  opponent: Opponent,
  random: () => number
) {
  let best = -Infinity;
  let choice = 0;
  for (const move of pseudoMoves(board)) {
    const capture = isCapture(board, move);
    if (!board.make(move)) continue;
    const mate = board.inCheck() && !hasLegalMove(board);
    const score =
      -evaluatePosition(board) -
      risk * exposed(board) +
      preference(board, move, capture, opponent) +
      spread * random();
    board.unmake();
    if (mate) return move;
    if (score > best) {
      best = score;
      choice = move;
    }
  }
  return choice;
}

function bias(board: EnginePosition, move: number, opponent: Opponent) {
  const capture = isCapture(board, move);
  const legal = board.make(move);
  assert.ok(legal, 'the search must return a legal move');
  const points = preference(board, move, capture, opponent);
  board.unmake();
  return points;
}

function search(
  engine: EngineSearch,
  limits: { depth: number; nodes: number },
  opponent: Opponent
) {
  const best = engine.best({ ...limits, without: 0 });
  if (!best?.move) return 0;
  if (opponent === 'ellis' || isMateScore(best.score)) return best.move;
  const second = engine.best({ ...limits, without: best.move });
  if (!second?.move || Math.abs(best.score - second.score) > 56)
    return best.move;
  return second.score + bias(engine.position, second.move, opponent) >
    best.score + bias(engine.position, best.move, opponent)
    ? second.move
    : best.move;
}

export function practiceMove(
  fen: string,
  level: Level,
  opponent: Opponent,
  random: () => number
) {
  assert.nonEmptyString(fen, 'practice requires a position');
  const limits = strength[level];
  if ('depth' in limits) {
    const move = search(new EngineSearch(fen), limits, opponent);
    if (move) return moveUci(move);
  }
  const learner = 'risk' in limits ? limits : strength.steady;
  const move = shallow(new EnginePosition(fen), learner, opponent, random);
  return move ? moveUci(move) : null;
}
