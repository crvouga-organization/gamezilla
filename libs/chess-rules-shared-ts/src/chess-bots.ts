import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess, type Move, type PieceSymbol } from 'chess.js';

const MATE_SCORE = 100_000;
const INF_SCORE = 1_000_000;

const PIECE_VALUE: Readonly<Record<PieceSymbol, number>> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

function moveUci(move: Move): string {
  return move.from + move.to + (move.promotion ?? '');
}

function centerBonus(file: number, rank: number): number {
  const df = Math.abs(file - 3.5);
  const dr = Math.abs(rank - 3.5);
  return Math.round(7 - (df + dr));
}

function piecePositionalBonus(
  type: PieceSymbol,
  color: 'w' | 'b',
  file: number,
  rankFromTop: number
): number {
  const rankFromOwnBack = color === 'w' ? 7 - rankFromTop : rankFromTop;
  switch (type) {
    case 'p':
      return rankFromOwnBack * 8 + (file >= 2 && file <= 5 ? 6 : 0);
    case 'n':
    case 'b':
      return centerBonus(file, rankFromTop) * 5;
    case 'r':
      return rankFromOwnBack === 6 ? 18 : 0;
    case 'q':
      return centerBonus(file, rankFromTop) * 2;
    case 'k':
      return 0;
  }
}

function evaluateBoard(board: Chess): number {
  const grid = board.board();
  let whiteScore = 0;
  for (let r = 0; r < 8; r += 1) {
    const row = grid[r];
    if (!row) continue;
    for (let c = 0; c < 8; c += 1) {
      const piece = row[c];
      if (piece === null || piece === undefined) continue;
      const value =
        PIECE_VALUE[piece.type] +
        piecePositionalBonus(piece.type, piece.color, c, r);
      whiteScore += piece.color === 'w' ? value : -value;
    }
  }
  return board.turn() === 'w' ? whiteScore : -whiteScore;
}

function movePriority(move: Move): number {
  let score = 0;
  if (move.captured !== undefined) {
    score += PIECE_VALUE[move.captured] * 10 - PIECE_VALUE[move.piece];
  }
  if (move.promotion !== undefined) {
    score += PIECE_VALUE[move.promotion] * 8;
  }
  if (move.san.includes('#')) score += 100_000;
  else if (move.san.includes('+')) score += 45;
  return score;
}

function orderedMoves(board: Chess, capturesOnly = false): Move[] {
  const all = board.moves({ verbose: true });
  const filtered = capturesOnly
    ? all.filter((m) => m.captured !== undefined || m.promotion !== undefined)
    : all;
  return filtered.sort((a, b) => {
    const diff = movePriority(b) - movePriority(a);
    if (diff !== 0) return diff;
    const ua = moveUci(a);
    const ub = moveUci(b);
    return ua < ub ? -1 : ua > ub ? 1 : 0;
  });
}

type SearchBudget = {
  nodes: number;
  readonly maxNodes: number;
};

function quiescence(
  board: Chess,
  alphaInitial: number,
  beta: number,
  qDepth: number,
  ply: number,
  budget: SearchBudget
): number {
  if (board.isCheckmate()) return -MATE_SCORE + ply;
  if (board.isDraw()) return 0;
  const standPat = evaluateBoard(board);
  if (qDepth <= 0 || budget.nodes >= budget.maxNodes) return standPat;
  let alpha = alphaInitial;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const tactical = orderedMoves(board, true);
  for (const move of tactical) {
    if (budget.nodes >= budget.maxNodes) break;
    budget.nodes += 1;
    board.move(move);
    const score = -quiescence(
      board,
      -beta,
      -alpha,
      qDepth - 1,
      ply + 1,
      budget
    );
    board.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(
  board: Chess,
  depth: number,
  alphaInitial: number,
  beta: number,
  qDepth: number,
  ply: number,
  budget: SearchBudget
): number {
  if (ply > 0 && board.isDraw()) return 0;
  if (depth <= 0) {
    return qDepth > 0
      ? quiescence(board, alphaInitial, beta, qDepth, ply, budget)
      : evaluateBoard(board);
  }
  const moves = orderedMoves(board);
  if (moves.length === 0) {
    return board.isCheck() ? -MATE_SCORE + ply : 0;
  }
  let alpha = alphaInitial;
  let best = -INF_SCORE;
  for (const move of moves) {
    if (budget.nodes >= budget.maxNodes && best > -INF_SCORE) break;
    budget.nodes += 1;
    board.move(move);
    const score = -negamax(
      board,
      depth - 1,
      -beta,
      -alpha,
      qDepth,
      ply + 1,
      budget
    );
    board.undo();
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

const DIFFICULTY_PROFILE: Readonly<
  Record<
    BotDifficulty,
    {
      readonly depth: number;
      readonly qDepth: number;
      readonly maxNodes: number;
      readonly jitterCp: number;
    }
  >
> = {
  easy: { depth: 1, qDepth: 0, maxNodes: 120, jitterCp: 220 },
  medium: { depth: 2, qDepth: 1, maxNodes: 700, jitterCp: 8 },
  hard: { depth: 3, qDepth: 2, maxNodes: 1800, jitterCp: 0 },
};

/**
 * Selects a legal UCI move for the chess bot at the requested difficulty.
 */
export function chooseChessBotMove(
  position: string,
  difficulty: BotDifficulty,
  random: () => number
): string | null {
  const board = new Chess(position);
  const moves = orderedMoves(board);
  if (moves.length === 0) return null;

  const profile = DIFFICULTY_PROFILE[difficulty];
  const budget: SearchBudget = { nodes: 0, maxNodes: profile.maxNodes };
  const scored: { readonly uci: string; readonly score: number }[] = [];

  for (const move of moves) {
    board.move(move);
    const immediateMate = board.isCheckmate();
    const score = immediateMate
      ? MATE_SCORE - 1
      : -negamax(
          board,
          profile.depth - 1,
          -INF_SCORE,
          INF_SCORE,
          profile.qDepth,
          1,
          budget
        );
    board.undo();
    if (immediateMate && difficulty !== 'easy') {
      return moveUci(move);
    }
    scored.push({ uci: moveUci(move), score });
  }

  let bestScore = -INF_SCORE;
  for (const entry of scored) {
    if (entry.score > bestScore) bestScore = entry.score;
  }

  if (bestScore >= MATE_SCORE - 10) {
    const mates = scored.filter((entry) => entry.score === bestScore);
    const chosen =
      mates[Math.min(mates.length - 1, Math.floor(random() * mates.length))];
    return chosen?.uci ?? null;
  }

  const windowCp = profile.jitterCp;
  const pool = scored.filter((entry) => entry.score >= bestScore - windowCp);
  const picked =
    pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return picked?.uci ?? scored[0]?.uci ?? null;
}
