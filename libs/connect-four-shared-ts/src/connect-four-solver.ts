import { present } from '@pkgs/assert-root-shared-ts/present';
import { type ConnectFour, legalColumns } from './connect-four';
import {
  type BitboardState,
  bitboardFromGame,
  bitMoveWins,
  positionHash,
  pushBitMove,
  undoBitMove,
  writeWinningMask,
} from './connect-four-bitboard';

import {
  clearTable,
  probeTable,
  SHARED_TT,
  storeTable,
  type TranspositionTable,
  TT_MASK,
} from './connect-four-tt';

const COLUMN_ORDER = [3, 2, 4, 1, 5, 0, 6] as const;
const BIT_COLUMNS = 7;
const BIT_ROWS = 6;
const SOLVER_WIN = 1_000_000;
const MATE_THRESHOLD = 900_000;
const MAX_PLIES = 42;
const COLUMN_WEIGHT = [1, 3, 6, 11, 6, 3, 1] as const;

type SearchContext = {
  readonly state: BitboardState;
  readonly tt: TranspositionTable;
  readonly maxNodes: number;
  nodes: number;
  aborted: boolean;
};

type SearchFrame = {
  readonly depth: number;
  readonly origAlpha: number;
  readonly keyA: number;
  readonly keyB: number;
  readonly slot: number;
  readonly moves: readonly number[];
  alpha: number;
  beta: number;
  bestScore: number;
  bestColumn: number;
  nextIndex: number;
  pendingColumn: number;
};

function isCurrentDisc(
  state: BitboardState,
  column: number,
  row: number
): boolean {
  const idx = column * 7 + row;
  return idx < 28
    ? (state.curLo & (1 << idx)) !== 0
    : (state.curHi & (1 << (idx - 28))) !== 0;
}

function columnDiscScore(state: BitboardState, column: number): number {
  const height = state.heights[column] ?? 0;
  const weight = present(COLUMN_WEIGHT[column], 'COLUMN_WEIGHT[column]');
  let score = 0;
  for (let row = 0; row < height; row++) {
    score += isCurrentDisc(state, column, row) ? weight : -weight;
  }
  return score;
}

const OWN_THREAT_SCRATCH = new Int32Array(2);
const OPP_THREAT_SCRATCH = new Int32Array(2);

function columnMask(lo: number, hi: number, column: number): number {
  return column < 4
    ? (lo >>> (column * 7)) & 0x3f
    : (hi >>> ((column - 4) * 7)) & 0x3f;
}

function scoreMaskAbove(mask: number, height: number): number {
  let score = 0;
  let prev = false;
  for (let row = height; row < BIT_ROWS; row++) {
    const wins = (mask & (1 << row)) !== 0;
    if (wins) {
      score += row === height ? 44 : 18;
      if (prev) score += 65;
    }
    prev = wins;
  }
  return score;
}

function firstRowAbove(mask: number, height: number): number {
  for (let row = height; row < BIT_ROWS; row++) {
    if ((mask & (1 << row)) !== 0) return row;
  }
  return -1;
}

function columnThreatScore(
  height: number,
  ownMask: number,
  oppMask: number,
  ownParity: number
): number {
  const ownAbove = ownMask >>> height;
  const oppAbove = oppMask >>> height;
  if ((ownAbove | oppAbove) === 0) return 0;
  const ownScore = ownAbove === 0 ? 0 : scoreMaskAbove(ownMask, height);
  const oppScore = oppAbove === 0 ? 0 : scoreMaskAbove(oppMask, height);
  const firstOwn = ownAbove === 0 ? -1 : firstRowAbove(ownMask, height);
  const firstOpp = oppAbove === 0 ? -1 : firstRowAbove(oppMask, height);
  return (
    ownScore - oppScore + parityBonus(height, ownParity, firstOwn, firstOpp)
  );
}

function parityBonus(
  height: number,
  ownParity: number,
  firstOwn: number,
  firstOpp: number
): number {
  let bonus = 0;
  if (
    firstOwn > height &&
    firstOwn % 2 === ownParity &&
    (firstOpp === -1 || firstOwn < firstOpp)
  )
    bonus += 44;
  if (
    firstOpp > height &&
    firstOpp % 2 === 1 - ownParity &&
    (firstOwn === -1 || firstOpp < firstOwn)
  )
    bonus -= 44;
  return bonus;
}

function evaluatePosition(state: BitboardState): number {
  const ownParity = state.turn === 1 ? 0 : 1;
  writeWinningMask(state.curLo, state.curHi, OWN_THREAT_SCRATCH);
  writeWinningMask(state.oppLo, state.oppHi, OPP_THREAT_SCRATCH);
  const ownLo = OWN_THREAT_SCRATCH[0] ?? 0;
  const ownHi = OWN_THREAT_SCRATCH[1] ?? 0;
  const oppLo = OPP_THREAT_SCRATCH[0] ?? 0;
  const oppHi = OPP_THREAT_SCRATCH[1] ?? 0;
  let score = 0;
  for (let column = 0; column < BIT_COLUMNS; column++) {
    score += columnDiscScore(state, column);
    score += columnThreatScore(
      state.heights[column] ?? 0,
      columnMask(ownLo, ownHi, column),
      columnMask(oppLo, oppHi, column),
      ownParity
    );
  }
  return score;
}

function adjustMateForParent(score: number): number {
  if (score > MATE_THRESHOLD) return score - 1;
  if (score < -MATE_THRESHOLD) return score + 1;
  return score;
}

function immediateWinColumn(state: BitboardState): number {
  for (const column of COLUMN_ORDER) {
    const row = state.heights[column] ?? BIT_ROWS;
    if (row < BIT_ROWS && bitMoveWins(state.curLo, state.curHi, column, row))
      return column;
  }
  return -1;
}

function orderedLegalMoves(
  state: BitboardState,
  ttMove: number
): readonly number[] {
  const moves: number[] = [];
  if (ttMove >= 0 && (state.heights[ttMove] ?? BIT_ROWS) < BIT_ROWS)
    moves.push(ttMove);
  for (const column of COLUMN_ORDER) {
    if (column !== ttMove && (state.heights[column] ?? BIT_ROWS) < BIT_ROWS)
      moves.push(column);
  }
  return moves;
}

function openFrame(
  ctx: SearchContext,
  depth: number,
  alpha: number,
  beta: number
): SearchFrame | number {
  const { state, tt } = ctx;
  if (state.discs >= MAX_PLIES) return 0;
  if (ctx.nodes >= ctx.maxNodes) {
    ctx.aborted = true;
    return evaluatePosition(state);
  }
  ctx.nodes++;
  if (immediateWinColumn(state) !== -1) return SOLVER_WIN + MAX_PLIES;
  const maxPossible = SOLVER_WIN + MAX_PLIES - 2;
  const cappedBeta = Math.min(beta, maxPossible);
  if (alpha >= cappedBeta) return cappedBeta;
  if (depth <= 0) return evaluatePosition(state);
  const [keyA, keyB] = positionHash(
    state.curLo,
    state.curHi,
    state.oppLo,
    state.oppHi
  );
  const slot = keyA & TT_MASK;
  const probe = probeTable(tt, {
    slot,
    keyA,
    keyB,
    depth,
    alpha,
    beta: cappedBeta,
  });
  if (probe.hitScore !== null) return probe.hitScore;
  return {
    depth,
    origAlpha: alpha,
    keyA,
    keyB,
    slot,
    moves: orderedLegalMoves(state, probe.ttMove),
    alpha,
    beta: cappedBeta,
    bestScore: -Infinity,
    bestColumn: -1,
    nextIndex: 0,
    pendingColumn: -1,
  };
}

function absorbChildScore(
  frame: SearchFrame,
  column: number,
  childValue: number
): void {
  const score = adjustMateForParent(-childValue);
  if (score > frame.bestScore) {
    frame.bestScore = score;
    frame.bestColumn = column;
  }
  if (score > frame.alpha) frame.alpha = score;
  if (frame.alpha >= frame.beta) frame.nextIndex = frame.moves.length;
}

function finishFrame(
  ctx: SearchContext,
  stack: SearchFrame[],
  frame: SearchFrame
): number {
  stack.pop();
  if (!ctx.aborted) storeTable(ctx.tt, frame);
  return frame.bestScore === -Infinity ? 0 : frame.bestScore;
}

function searchRoot(
  ctx: SearchContext,
  depth: number,
  alpha: number,
  beta: number
): number {
  const root = openFrame(ctx, depth, alpha, beta);
  if (typeof root === 'number') return root;
  const stack: SearchFrame[] = [root];
  const stepLimit = Math.max(4_096, ctx.maxNodes * 8);
  let returned = 0;

  for (let step = 0; step < stepLimit; step++) {
    const frame = stack.at(-1);
    if (frame === undefined) return returned;
    if (frame.pendingColumn !== -1) {
      const col = frame.pendingColumn;
      frame.pendingColumn = -1;
      undoBitMove(ctx.state, col);
      if (ctx.aborted) {
        returned = finishFrame(ctx, stack, frame);
        continue;
      }
      absorbChildScore(frame, col, returned);
      continue;
    }
    if (ctx.aborted || frame.nextIndex >= frame.moves.length) {
      returned = finishFrame(ctx, stack, frame);
      continue;
    }
    const column = present(frame.moves[frame.nextIndex], 'frame.moves[next]');
    frame.nextIndex++;
    pushBitMove(ctx.state, column);
    frame.pendingColumn = column;
    const child = openFrame(ctx, frame.depth - 1, -frame.beta, -frame.alpha);
    if (typeof child === 'number') returned = child;
    else stack.push(child);
  }
  throw new RangeError('Connect Four solver exceeded its step bound');
}

export function matePliesFromScore(score: number): number | null {
  const magnitude = Math.abs(score);
  if (magnitude < MATE_THRESHOLD) return null;
  const plies = SOLVER_WIN + MAX_PLIES + 1 - magnitude;
  return plies >= 1 ? plies : 1;
}

export function openingBookColumn(game: ConnectFour): number | null {
  if (game.moves.length === 0) return 3;
  if (game.moves.length === 1 && game.moves[0] === 3) return 3;
  return null;
}

export type SolverColumnEvaluation = {
  readonly column: number;
  readonly score: number;
  readonly forced: 'win' | 'loss' | null;
  readonly mateInPlies: number | null;
};

function evaluateSingleColumn(
  state: BitboardState,
  column: number,
  targetDepth: number,
  budget: number
): SolverColumnEvaluation {
  const row = state.heights[column] ?? BIT_ROWS;
  if (bitMoveWins(state.curLo, state.curHi, column, row)) {
    return {
      column,
      score: SOLVER_WIN + MAX_PLIES,
      forced: 'win',
      mateInPlies: 1,
    };
  }
  let finalScore = 0;
  let totalNodes = 0;
  const startDepth = Math.min(targetDepth, 4);
  for (let depth = startDepth; depth <= targetDepth; depth++) {
    const budgetLeft = budget - totalNodes;
    if (budgetLeft <= 0) break;
    const ctx: SearchContext = {
      state,
      tt: SHARED_TT,
      maxNodes: budgetLeft,
      nodes: 0,
      aborted: false,
    };
    pushBitMove(state, column);
    const child = -searchRoot(ctx, depth - 1, -Infinity, Infinity);
    undoBitMove(state, column);
    totalNodes += ctx.nodes;
    if (ctx.aborted && depth > startDepth) break;
    finalScore = adjustMateForParent(child);
    if (Math.abs(finalScore) >= MATE_THRESHOLD) break;
  }
  return {
    column,
    score: finalScore,
    forced:
      finalScore >= MATE_THRESHOLD
        ? 'win'
        : finalScore <= -MATE_THRESHOLD
          ? 'loss'
          : null,
    mateInPlies: matePliesFromScore(finalScore),
  };
}

export function solveAllColumns(
  game: ConnectFour,
  options: { readonly maxDepth: number; readonly maxNodes: number }
): SolverColumnEvaluation[] {
  const legal = legalColumns(game);
  if (legal.length === 0) return [];
  clearTable(SHARED_TT);
  const state = bitboardFromGame(game);
  const targetDepth = Math.min(options.maxDepth, MAX_PLIES - state.discs);
  const perColumnBudget = Math.max(
    1_500,
    Math.floor(options.maxNodes / legal.length)
  );
  const results = COLUMN_ORDER.filter((col) => legal.includes(col)).map((col) =>
    evaluateSingleColumn(state, col, targetDepth, perColumnBudget)
  );
  return results.sort((a, b) => b.score - a.score);
}

function searchDepthIteration(
  state: BitboardState,
  movesToTry: readonly number[],
  depth: number,
  budget: number
): {
  readonly bestColumn: number;
  readonly bestScore: number;
  readonly nodes: number;
  readonly aborted: boolean;
} {
  let bestColumn = present(movesToTry[0], 'movesToTry[0]');
  let bestScore = -Infinity;
  let alpha = -Infinity;
  let nodes = 0;
  for (const column of movesToTry) {
    const budgetLeft = budget - nodes;
    if (budgetLeft <= 0) return { bestColumn, bestScore, nodes, aborted: true };
    const row = state.heights[column] ?? BIT_ROWS;
    if (bitMoveWins(state.curLo, state.curHi, column, row))
      return {
        bestColumn: column,
        bestScore: SOLVER_WIN + MAX_PLIES,
        nodes,
        aborted: false,
      };
    const ctx: SearchContext = {
      state,
      tt: SHARED_TT,
      maxNodes: budgetLeft,
      nodes: 0,
      aborted: false,
    };
    pushBitMove(state, column);
    const child = -searchRoot(ctx, depth - 1, -Infinity, -alpha);
    undoBitMove(state, column);
    nodes += ctx.nodes;
    if (ctx.aborted) return { bestColumn, bestScore, nodes, aborted: true };
    const score = adjustMateForParent(child);
    if (score > bestScore) {
      bestScore = score;
      bestColumn = column;
    }
    if (score > alpha) alpha = score;
  }
  return { bestColumn, bestScore, nodes, aborted: false };
}

export function chooseSolvedColumn(
  game: ConnectFour,
  candidates: readonly number[],
  options: {
    readonly maxDepth: number;
    readonly maxNodes: number;
    readonly useBook: boolean;
  }
): number {
  if (candidates.length === 1) return present(candidates[0], 'candidates[0]');
  if (options.useBook) {
    const book = openingBookColumn(game);
    if (book !== null && candidates.includes(book)) return book;
  }
  const state = bitboardFromGame(game);
  const targetDepth = Math.min(options.maxDepth, MAX_PLIES - state.discs);
  clearTable(SHARED_TT);
  const ordered = COLUMN_ORDER.filter((column) => candidates.includes(column));
  let bestColumn: number = present(ordered[0], 'ordered[0]');
  let totalNodes = 0;
  const startDepth = Math.min(targetDepth, 4);

  for (let depth = startDepth; depth <= targetDepth; depth++) {
    const movesToTry = [
      bestColumn,
      ...ordered.filter((col) => col !== bestColumn),
    ];
    const pass = searchDepthIteration(
      state,
      movesToTry,
      depth,
      options.maxNodes - totalNodes
    );
    totalNodes += pass.nodes;
    if (pass.aborted && depth > startDepth) break;
    bestColumn = pass.bestColumn;
    if (pass.bestScore >= MATE_THRESHOLD) break;
  }
  return bestColumn;
}
