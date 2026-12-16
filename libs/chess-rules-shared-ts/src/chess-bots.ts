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

function centerFileBonus(file: number): number {
  return file >= 2 && file <= 5 ? 6 : 0;
}

function piecePositionalBonus(
  type: PieceSymbol,
  color: 'w' | 'b',
  file: number,
  rankFromTop: number
): number {
  const rankFromOwnBack = color === 'w' ? 7 - rankFromTop : rankFromTop;
  const center = centerBonus(file, rankFromTop);
  if (type === 'p') return rankFromOwnBack * 8 + centerFileBonus(file);
  if (type === 'n' || type === 'b') return center * 5;
  if (type === 'r') return rankFromOwnBack === 6 ? 18 : 0;
  return type === 'q' ? center * 2 : 0;
}

function evaluateBoard(board: Chess): number {
  const grid = board.board();
  let whiteScore = 0;
  for (let r = 0; r < 8; r += 1) {
    const row = grid[r];
    if (!row) continue;
    for (let c = 0; c < 8; c += 1) {
      const piece = row[c];
      if (!piece) continue;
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

type SearchFrame = {
  readonly alpha: number;
  readonly beta: number;
  readonly ply: number;
  readonly budget: SearchBudget;
};

type NodeEvaluator = (board: Chess, frame: SearchFrame) => number;

function searchMoveChild(
  board: Chess,
  move: Move,
  frame: SearchFrame & { readonly alpha: number },
  next: NodeEvaluator
): number {
  frame.budget.nodes += 1;
  board.move(move);
  const score = -next(board, {
    alpha: -frame.beta,
    beta: -frame.alpha,
    ply: frame.ply + 1,
    budget: frame.budget,
  });
  board.undo();
  return score;
}

function isNonStalemateDraw(board: Chess): boolean {
  return (
    board.isDrawByFiftyMoves() ||
    board.isInsufficientMaterial() ||
    board.isThreefoldRepetition()
  );
}

function baseLeaf(board: Chess, frame: SearchFrame): number {
  if (frame.ply > 0 && isNonStalemateDraw(board)) return 0;
  if (board.isCheckmate()) return -MATE_SCORE + frame.ply;
  return evaluateBoard(board);
}

function stepQuiescence(next: NodeEvaluator): NodeEvaluator {
  return (board, frame) => {
    if (board.isCheckmate()) return -MATE_SCORE + frame.ply;
    if (frame.ply > 0 && isNonStalemateDraw(board)) return 0;
    const standPat = evaluateBoard(board);
    if (frame.budget.nodes >= frame.budget.maxNodes) return standPat;
    if (standPat >= frame.beta) return frame.beta;
    let alpha = Math.max(frame.alpha, standPat);
    for (const move of orderedMoves(board, true)) {
      if (frame.budget.nodes >= frame.budget.maxNodes) break;
      const score = searchMoveChild(board, move, { ...frame, alpha }, next);
      if (score >= frame.beta) return frame.beta;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  };
}

function searchNegamaxMoves(
  board: Chess,
  moves: readonly Move[],
  frame: SearchFrame,
  next: NodeEvaluator
): number {
  let alpha = frame.alpha;
  let best = -INF_SCORE;
  for (const move of moves) {
    if (frame.budget.nodes >= frame.budget.maxNodes && best > -INF_SCORE) {
      break;
    }
    const score = searchMoveChild(board, move, { ...frame, alpha }, next);
    best = Math.max(best, score);
    alpha = Math.max(alpha, score);
    if (alpha >= frame.beta) break;
  }
  return best;
}

function stepNegamax(next: NodeEvaluator): NodeEvaluator {
  return (board, frame) => {
    if (frame.ply > 0 && isNonStalemateDraw(board)) return 0;
    if (frame.budget.nodes >= frame.budget.maxNodes) {
      return baseLeaf(board, frame);
    }
    const moves = orderedMoves(board);
    if (moves.length === 0) {
      return board.isCheck() ? -MATE_SCORE + frame.ply : 0;
    }
    return searchNegamaxMoves(board, moves, frame, next);
  };
}

function buildEvaluator(depth: number, qDepth: number): NodeEvaluator {
  let evaluator: NodeEvaluator = baseLeaf;
  for (let q = 0; q < qDepth; q += 1) {
    evaluator = stepQuiescence(evaluator);
  }
  for (let d = 0; d < depth; d += 1) {
    evaluator = stepNegamax(evaluator);
  }
  return evaluator;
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
  easy: { depth: 1, qDepth: 0, maxNodes: 60, jitterCp: 220 },
  medium: { depth: 2, qDepth: 1, maxNodes: 200, jitterCp: 8 },
  hard: { depth: 3, qDepth: 1, maxNodes: 450, jitterCp: 0 },
};

type ScoredMove = { readonly uci: string; readonly score: number };

function pickFromBand(
  scored: readonly ScoredMove[],
  floorScore: number,
  random: () => number
): string | null {
  const pool = scored.filter((entry) => entry.score >= floorScore);
  const picked =
    pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return picked?.uci ?? scored[0]?.uci ?? null;
}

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
  const evaluateChild = buildEvaluator(profile.depth - 1, profile.qDepth);
  const scored: ScoredMove[] = [];
  let bestScore = -INF_SCORE;

  for (const move of moves) {
    board.move(move);
    const immediateMate = board.isCheckmate();
    const rootAlpha =
      bestScore > -INF_SCORE ? bestScore - profile.jitterCp - 1 : -INF_SCORE;
    const score = immediateMate
      ? MATE_SCORE - 1
      : -evaluateChild(board, {
          alpha: -INF_SCORE,
          beta: -rootAlpha,
          ply: 1,
          budget,
        });
    board.undo();
    if (immediateMate && difficulty !== 'easy') return moveUci(move);
    bestScore = Math.max(bestScore, score);
    scored.push({ uci: moveUci(move), score });
  }

  const floorScore =
    bestScore >= MATE_SCORE - 10 ? bestScore : bestScore - profile.jitterCp;
  return pickFromBand(scored, floorScore, random);
}
