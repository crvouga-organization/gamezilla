import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { PropertyInvariant } from '@platform/deterministic-scenario-shared/property-target';
import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { PuzzleSolution } from '@platform/turn-game-shared/puzzle-content';
import { nextPick } from '@product/game-scenarios-harness/draws';
import type { Thread, ThreadBoard } from '@product/numberlink-harness/threads';
import {
  brokenRules,
  cellAt,
  drawnThrough,
  isFinished,
  isJoined,
  placeOf,
} from '@product/numberlink-harness/threads';
import type { PathCheck } from '@product/numberlink-shared/numberlink-path-check';
import { checkNumberlinkPaths } from '@product/numberlink-shared/numberlink-path-check';
import { numberlinkPuzzleContent } from '@product/numberlink-shared/numberlink-puzzle-content';
import { findNumberlinkSolution } from '@product/numberlink-shared/numberlink-solver-fast';
import type { NumberlinkState } from '@product/numberlink-shared/numberlink-types';
import fc from 'fast-check';
import {
  definitionOf,
  readDrawing,
  strayDrawing,
  threadsIn,
} from './numberlink-guide';
import { madeThreads, threadDefinition } from './thread-boards';
import { canReach, solutionsOf } from './thread-search';

export type NumberlinkSolvers = {
  readonly solve: (definition: string) => PuzzleSolution;
  readonly quick: typeof findNumberlinkSolution;
  readonly hint: (definition: string, state: string) => string | null;
  readonly check: typeof checkNumberlinkPaths;
};

type Known = {
  readonly definition: string;
  readonly board: ThreadBoard;
  readonly solutions: number | null;
  readonly partial: readonly Thread[];
};

const LARGEST = 5;
const QUICK_BUDGET = 400;
const MOST_HINTS = 60;
const BASIS =
  'product/games/numberlink/specs/draw-paths.feature and complete-and-edit.feature, searched exhaustively';

export const SHIPPED_THREAD_SOLVERS: NumberlinkSolvers = {
  solve: (definition) =>
    present(numberlinkPuzzleContent.solver, 'the solver').solve(definition),
  quick: findNumberlinkSolution,
  hint: (definition, state) =>
    numberlinkPuzzleContent.hint?.(definition, state) ?? null,
  check: checkNumberlinkPaths,
};

const KNOWN = new WeakMap<readonly number[], Known>();

function partlyDrawn(
  board: ThreadBoard,
  definition: string,
  pick: number
): readonly Thread[] {
  let threads: readonly Thread[] = [];
  let next = pick;
  for (let drawing = 0; drawing < pick % 8; drawing += 1) {
    next = nextPick(next);
    threads =
      drawnOn(board, threads, strayDrawing(definition, next)) ?? threads;
  }
  return threads;
}

function drawnOn(
  board: ThreadBoard,
  threads: readonly Thread[],
  action: string
): readonly Thread[] | null {
  const drawing = readDrawing(action);
  if (drawing === null) return null;
  const { pairId, cells } = drawing;
  if (brokenRules(board, pairId, cells).length > 0) return null;
  return drawnThrough(threads, {
    pair: pairId,
    cells: cells.map((place) => cellAt(board, place)),
  });
}

function known(shape: readonly number[]): Known {
  const earlier = KNOWN.get(shape);
  if (earlier !== undefined) return earlier;
  const { board } = madeThreads(shape, LARGEST);
  const definition = threadDefinition(board);
  const found = {
    definition,
    board,
    solutions: solutionsOf(board, 2),
    partial: partlyDrawn(board, definition, shape.at(-1) ?? 0),
  };
  KNOWN.set(shape, found);
  return found;
}

function stateOf(board: ThreadBoard, threads: readonly Thread[]) {
  return {
    paths: threads.map(({ pair, cells }) => ({
      pairId: pair,
      cells: cells.map((cell) => placeOf(cell, board)),
    })),
  };
}

function broken(claim: string, { definition }: Known, evidence: string): never {
  throw new BrokenContract(claim, `${evidence}; puzzle ${definition}`);
}

function mustSolve(found: Known, name: string, state: NumberlinkState): void {
  const { board } = found;
  const threads = threadsIn(board, JSON.stringify(state));
  const cells = threads.flatMap((thread) => thread.cells);
  const lawful = state.paths.every(
    ({ pairId, cells: places }) =>
      brokenRules(board, pairId, places).length === 0
  );
  if (
    !lawful ||
    new Set(cells).size !== cells.length ||
    !isFinished(board, threads)
  )
    broken(
      'a solver gives a drawing that is no solution',
      found,
      `${name}: ${JSON.stringify(state)}`
    );
}

function solutionsFollowTheRules(
  solvers: NumberlinkSolvers,
  found: Known
): void {
  const solved = solvers.solve(found.definition);
  if (solved.status === 'solved') {
    const paths = stateOf(found.board, threadsIn(found.board, solved.state));
    mustSolve(found, 'solver', paths);
  }
  const quick = solvers.quick(definitionOf(found.definition), QUICK_BUDGET);
  if (quick !== null) mustSolve(found, 'quick solver', quick);
}

function solverDecidesRightly(solvers: NumberlinkSolvers, found: Known): void {
  const { status } = solvers.solve(found.definition);
  if (status === 'inconclusive' || found.solutions === null) return;
  if ((status === 'solved') !== found.solutions > 0)
    broken(
      found.solutions > 0
        ? 'the solver finds no solution for a board that has one'
        : 'the solver solves a board that has no solution',
      found,
      status
    );
}

function uniquenessIsExact(solvers: NumberlinkSolvers, found: Known): void {
  const solved = solvers.solve(found.definition);
  if (solved.status !== 'solved' || solved.uniqueness === 'unknown') return;
  if (found.solutions === null) return;
  if ((solved.uniqueness === 'unique') !== (found.solutions === 1))
    broken(
      'the solver misjudges whether a board has a single solution',
      found,
      `${solved.uniqueness}, with ${String(found.solutions)} solutions found`
    );
}

function hintsFinishTheDrawing(solvers: NumberlinkSolvers, found: Known): void {
  const { board, definition, solutions, partial } = found;
  let threads = partial;
  for (let given = 0; given < MOST_HINTS; given += 1) {
    if (isFinished(board, threads)) return;
    const state = JSON.stringify(stateOf(board, threads));
    const hint = solvers.hint(definition, state);
    if (hint === null) {
      if (solutions === null || solutions === 0) return;
      return broken('a board that can be solved gets no hint', found, state);
    }
    const after = drawnOn(board, threads, hint);
    if (after === null)
      return broken('a hint cannot be drawn', found, `${hint} on ${state}`);
    threads = after;
  }
  broken(
    'following the hints never solves the board',
    found,
    JSON.stringify(stateOf(board, partial))
  );
}

function cutOffFrom(
  { board, partial }: Known,
  pair: string,
  without: string | null
): boolean {
  const left = partial.filter((thread) => thread.pair !== without);
  const [a, b] = present(board.ends.get(pair), 'the ends of a pair');
  const own = left.find((thread) => thread.pair === pair)?.cells ?? [a];
  const goal = own[0] === a ? b : a;
  const taken = new Set([
    ...left.flatMap(({ cells }) => cells),
    ...[...board.ends.values()].flat(),
  ]);
  return !canReach(board, taken, own.at(-1) ?? a, goal);
}

function cutOffIsTrue(
  found: Known,
  check: Extract<PathCheck, { readonly kind: 'blocked' }>,
  says: string
): void {
  const { board, partial } = found;
  const { pair, redraw } = check;
  if (isJoined(board, partial, pair) || !cutOffFrom(found, pair, null))
    broken('a pair counts as cut off although it is not', found, says);
  if (redraw !== undefined && cutOffFrom(found, pair, redraw))
    broken('shortening the named path makes no room', found, says);
}

function expectedCheck(found: Known): PathCheck['kind'] {
  const { board, partial } = found;
  const open = [...board.ends.keys()].filter(
    (pair) => !isJoined(board, partial, pair)
  );
  if (open.some((pair) => cutOffFrom(found, pair, null))) return 'blocked';
  if (open.length > 0) return 'clear';
  return isFinished(board, partial) ? 'complete' : 'coverage';
}

function cutOffPairsAreCutOff(solvers: NumberlinkSolvers, found: Known): void {
  const { board, definition, partial } = found;
  const drawing = stateOf(board, partial);
  const check = solvers.check(definitionOf(definition), drawing);
  const says = `${JSON.stringify(check)} for ${JSON.stringify(drawing)}`;
  if (check.kind === 'inconclusive') return;
  if (check.kind === 'blocked') cutOffIsTrue(found, check, says);
  else if (check.kind !== expectedCheck(found))
    broken('the check of the paths misjudges the drawing', found, says);
}

function mirroredBoardsAgree(solvers: NumberlinkSolvers, found: Known): void {
  const { board, definition } = found;
  const mirrored: ThreadBoard = {
    ...board,
    ends: new Map(
      [...board.ends].map(([pair, ends]) => {
        const [a, b] = ends.map((cell) => {
          const { x, y } = placeOf(cell, board);
          return cellAt(board, { x: board.width - 1 - x, y });
        });
        return [pair, [a ?? 0, b ?? 0]];
      })
    ),
  };
  const [own, other] = [definition, threadDefinition(mirrored)].map((text) => {
    const solved = solvers.solve(text);
    return solved.status === 'solved' ? solved.uniqueness : solved.status;
  });
  const undecided = ['inconclusive', 'unknown'];
  if (own === other || undecided.includes(String(own))) return;
  if (!undecided.includes(String(other)))
    broken(
      'the solver judges a mirrored board differently',
      found,
      `${String(own)} and ${String(other)}`
    );
}

type Law = {
  readonly id: string;
  readonly contract: string;
  readonly check: (solvers: NumberlinkSolvers, found: Known) => void;
};

const LAWS: readonly Law[] = [
  {
    id: 'numberlink.solutions-follow-the-rules',
    contract:
      'A solution given by a solver connects every pair by lawful paths and covers every cell.',
    check: solutionsFollowTheRules,
  },
  {
    id: 'numberlink.the-solver-decides-rightly',
    contract:
      'A solver that comes to an end finds a solution exactly when there is one.',
    check: solverDecidesRightly,
  },
  {
    id: 'numberlink.uniqueness-is-exact',
    contract:
      'A board counts as having a single solution exactly when it has one and no other.',
    check: uniquenessIsExact,
  },
  {
    id: 'numberlink.hints-finish-the-drawing',
    contract:
      'On a board that can be solved there is always a hint, it can be drawn, and the hints finish the drawing.',
    check: hintsFinishTheDrawing,
  },
  {
    id: 'numberlink.cut-off-pairs-are-cut-off',
    contract:
      'A pair counts as cut off exactly when the drawn paths leave it no way, and shortening the named path makes room.',
    check: cutOffPairsAreCutOff,
  },
  {
    id: 'numberlink.mirrored-boards-agree',
    contract: 'A mirrored board is judged like the original.',
    check: mirroredBoardsAgree,
  },
];

function lawInvariant(
  solvers: NumberlinkSolvers,
  { id, contract, check }: Law
): PropertyInvariant<number[]> {
  return {
    id,
    contract,
    domain: 'gameplay',
    guarantee: 'safety',
    severity: 'high',
    scope: 'one small board',
    timing: 'step',
    needs: [],
    evidence: 'the board and both answers',
    basis: BASIS,
    trust: 'proven',
    check: (shape) => {
      check(solvers, known(shape));
    },
  };
}

export function numberlinkSolverTarget(
  solvers: NumberlinkSolvers,
  suffix = ''
): ScenarioTarget {
  return propertyTarget<number[]>({
    id: `games/numberlink/solvers${suffix}`,
    title:
      'numberlink: solvers, hints and the path check against exhaustive search',
    domain: 'gameplay',
    sources: [
      'product/game-catalog/puzzle-models-harness',
      'product/games/numberlink/numberlink-shared',
    ],
    mechanisms: ['property-based', 'model-based', 'metamorphic'],
    input: fc.array(fc.nat({ max: 999 }), { minLength: 6, maxLength: 70 }),
    isInput: (value): value is number[] =>
      Array.isArray(value) && value.every((part) => typeof part === 'number'),
    invariants: LAWS.map((law) => lawInvariant(solvers, law)),
    features: (shape) => {
      const { board, solutions, partial } = known(shape);
      return [
        `size:${String(board.width)}x${String(board.height)}`,
        `pairs:${String(board.ends.size)}`,
        `solutions:${String(solutions)}`,
        `drawn:${String(partial.length)}`,
      ];
    },
  });
}
