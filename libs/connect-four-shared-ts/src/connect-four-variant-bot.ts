import { present } from '@pkgs/assert-root-shared-ts/present';
import { type ConnectFour, type Disc, playStep } from './connect-four';
import type { ConnectFourStep } from './connect-four-steps';
import { forcesFinish, legalSteps } from './connect-four-variants';

const DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

const WIN_SCORE = 1_000_000;
const MAX_NODES = 6_000;

function windowCounts(
  game: ConnectFour,
  start: { readonly x: number; readonly y: number },
  dir: readonly [number, number],
  player: Disc
): { readonly own: number; readonly opp: number } | null {
  const [dx, dy] = dir;
  const endX = start.x + (game.connect - 1) * dx;
  const endY = start.y + (game.connect - 1) * dy;
  if (endX < 0 || endX >= game.columns || endY < 0 || endY >= game.rows)
    return null;
  let own = 0;
  let opp = 0;
  for (let n = 0; n < game.connect; n++) {
    const x = start.x + n * dx;
    const y = start.y + n * dy;
    const disc = game.board[y * game.columns + x] ?? 0;
    if (disc === player) own++;
    else if (disc !== 0) opp++;
  }
  return { own, opp };
}

function scoreWindow(
  game: ConnectFour,
  start: { readonly x: number; readonly y: number },
  dir: readonly [number, number],
  player: Disc
): number {
  const counts = windowCounts(game, start, dir, player);
  if (counts === null) return 0;
  if (
    (counts.own > 0 && counts.opp > 0) ||
    (counts.own === 0 && counts.opp === 0)
  )
    return 0;
  const count = counts.own > 0 ? counts.own : counts.opp;
  const weight = count >= game.connect ? WIN_SCORE : 3 ** count;
  return counts.own > 0 ? weight : -weight;
}

function evaluateVariantBoard(game: ConnectFour, player: Disc): number {
  const center = Math.floor(game.columns / 2);
  let score = 0;
  for (let row = 0; row < game.rows; row++) {
    const disc = game.board[row * game.columns + center] ?? 0;
    if (disc !== 0) score += disc === player ? 6 : -6;
  }
  for (let y = 0; y < game.rows; y++) {
    for (let x = 0; x < game.columns; x++) {
      for (const dir of DIRECTIONS) {
        score += scoreWindow(game, { x, y }, dir, player);
      }
    }
  }
  return score;
}

function stepOrderScore(step: ConnectFourStep, columns: number): number {
  const center = (columns - 1) / 2;
  const dist = Math.abs(step.column - center);
  return step.kind === 'pop' ? dist + columns : dist;
}

function orderedSteps(game: ConnectFour): readonly ConnectFourStep[] {
  return [...legalSteps(game)].sort(
    (a, b) => stepOrderScore(a, game.columns) - stepOrderScore(b, game.columns)
  );
}

function scoreOf(game: ConnectFour, side: Disc): number {
  return side === 1 ? game.scores[0] : game.scores[1];
}

function winsImmediately(
  game: ConnectFour,
  step: ConnectFourStep,
  mover: Disc
): boolean {
  const next = playStep(game, step);
  if (next === null) return false;
  if (next.result === mover) return true;
  return next.round > game.round && scoreOf(next, mover) > scoreOf(game, mover);
}

function opponentCanWinNext(game: ConnectFour): boolean {
  if (game.result !== 0) return false;
  const mover = game.turn;
  return legalSteps(game).some((step) => winsImmediately(game, step, mover));
}

function tacticalSteps(game: ConnectFour): readonly ConnectFourStep[] {
  const steps = orderedSteps(game);
  if (steps.length <= 1) return steps;
  const mover = game.turn;
  const winning = steps.filter((step) => winsImmediately(game, step, mover));
  if (winning.length > 0) return winning;
  const safe = steps.filter((step) => {
    const next = playStep(game, step);
    if (next === null) return false;
    if (next.result !== 0 && next.result !== 3) return next.result === mover;
    if (next.round > game.round) {
      const opponent = mover === 1 ? 2 : 1;
      return scoreOf(next, opponent) === scoreOf(game, opponent);
    }
    return !opponentCanWinNext(next);
  });
  return safe.length > 0 ? safe : steps;
}

type VariantFrame = {
  readonly game: ConnectFour;
  readonly depth: number;
  readonly steps: readonly ConnectFourStep[];
  alpha: number;
  beta: number;
  best: number;
  index: number;
  waiting: boolean;
};

type Budget = { nodes: number; readonly maxNodes: number };

function openVariantFrame(
  game: ConnectFour,
  depth: number,
  bounds: { readonly alpha: number; readonly beta: number },
  budget: Budget
): VariantFrame | number {
  budget.nodes++;
  if (game.result === 3) return 0;
  if (game.result !== 0)
    return game.result === game.turn ? WIN_SCORE : -WIN_SCORE;
  if (depth <= 0 || budget.nodes >= budget.maxNodes)
    return evaluateVariantBoard(game, game.turn);
  const steps = orderedSteps(game);
  if (steps.length === 0) return 0;
  return {
    game,
    depth,
    steps,
    alpha: bounds.alpha,
    beta: bounds.beta,
    best: -Infinity,
    index: 0,
    waiting: false,
  };
}

function stepResultScore(
  before: ConnectFour,
  after: ConnectFour,
  depth: number
): number | null {
  if (after.result === before.turn) return WIN_SCORE + depth;
  if (after.result === 3) return 0;
  if (after.result !== 0) return -(WIN_SCORE + depth);
  if (after.round > before.round) {
    if (scoreOf(after, before.turn) > scoreOf(before, before.turn))
      return WIN_SCORE + depth;
    const opp = before.turn === 1 ? 2 : 1;
    if (scoreOf(after, opp) > scoreOf(before, opp)) return -(WIN_SCORE + depth);
    return 0;
  }
  return null;
}

function absorbVariantScore(frame: VariantFrame, score: number): void {
  if (score > frame.best) frame.best = score;
  if (score > frame.alpha) frame.alpha = score;
  if (frame.alpha >= frame.beta) frame.index = frame.steps.length;
}

function searchVariant(
  start: ConnectFour,
  depth: number,
  budget: Budget
): number {
  const root = openVariantFrame(
    start,
    depth,
    { alpha: -Infinity, beta: Infinity },
    budget
  );
  if (typeof root === 'number') return root;
  const stack: VariantFrame[] = [root];
  let returned = 0;
  const limit = budget.maxNodes * 8;
  for (let tick = 0; tick < limit; tick++) {
    const frame = stack.at(-1);
    if (frame === undefined) return returned;
    if (frame.waiting) {
      frame.waiting = false;
      absorbVariantScore(frame, -returned);
      continue;
    }
    if (frame.index >= frame.steps.length) {
      stack.pop();
      returned = frame.best === -Infinity ? 0 : frame.best;
      continue;
    }
    const step = present(frame.steps[frame.index], 'frame.steps[index]');
    frame.index++;
    const next = playStep(frame.game, step);
    if (next === null) continue;
    const immediate = stepResultScore(frame.game, next, frame.depth);
    if (immediate !== null) {
      absorbVariantScore(frame, immediate);
      continue;
    }
    const child = openVariantFrame(
      next,
      frame.depth - 1,
      { alpha: -frame.beta, beta: -frame.alpha },
      budget
    );
    if (typeof child === 'number') absorbVariantScore(frame, -child);
    else {
      frame.waiting = true;
      stack.push(child);
    }
  }
  return returned;
}

export function chooseVariantStep(
  game: ConnectFour,
  difficulty: 'easy' | 'medium' | 'hard',
  random: () => number
): ConnectFourStep | null {
  const candidates = tacticalSteps(game);
  if (candidates.length === 0) return null;
  if (difficulty === 'easy') {
    const index = Math.floor(random() * candidates.length);
    return present(
      candidates[Math.min(candidates.length - 1, Math.max(0, index))],
      'candidate step'
    );
  }
  if (candidates.length === 1) return present(candidates[0], 'candidates[0]');
  const depth = difficulty === 'hard' ? 3 : 2;
  const perMove = Math.max(600, Math.floor(MAX_NODES / candidates.length));
  let selected = present(candidates[0], 'candidates[0]');
  let bestScore = -Infinity;
  for (const step of candidates) {
    const next = playStep(game, step);
    if (next === null) continue;
    const immediate = stepResultScore(game, next, depth);
    const score =
      immediate !== null
        ? immediate
        : -searchVariant(next, depth - 1, { nodes: 0, maxNodes: perMove });
    if (score > bestScore) {
      bestScore = score;
      selected = step;
    }
  }
  return selected;
}

export function evaluateVariantSteps(game: ConnectFour) {
  return orderedSteps(game)
    .map((step) => {
      const next = present(playStep(game, step), 'legal variant action');
      const immediate = stepResultScore(game, next, 2);
      const estimate =
        immediate ?? -searchVariant(next, 1, { nodes: 0, maxNodes: 100 });
      const setup =
        immediate === null &&
        Math.abs(estimate) < WIN_SCORE &&
        forcesFinish(next);
      const score = setup ? WIN_SCORE : estimate;
      const forced =
        score >= WIN_SCORE
          ? ('win' as const)
          : score <= -WIN_SCORE
            ? ('loss' as const)
            : null;
      return {
        ...step,
        score,
        forced,
        mateInPlies:
          forced === null ? null : setup ? 3 : immediate === null ? 2 : 1,
      };
    })
    .sort((a, b) => b.score - a.score);
}
