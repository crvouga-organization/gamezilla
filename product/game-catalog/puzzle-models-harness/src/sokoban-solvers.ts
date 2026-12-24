import { chosen } from '@product/game-scenarios-harness/draws';
import { analyzeSokobanDeadlock } from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import { solveSokobanByPushes } from '@product/sokoban-shared/sokoban-push-solver';
import {
  checkSokobanBoardSolvability,
  sokobanPuzzleContent,
} from '@product/sokoban-shared/sokoban-puzzle-content';
import {
  solveSokoban,
  solveSokobanOptimalMoves,
} from '@product/sokoban-shared/sokoban-solver';
import type { SokobanBoard } from '@product/sokoban-shared/sokoban-types';
import { columnOf, rowOf } from '@product/turn-game-scenarios-harness/counting';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type {
  PropertyDefinition,
  PropertyInvariant,
} from '@platform/deterministic-scenario-shared/property-target';
import { propertyTarget } from '@platform/deterministic-scenario-shared/property-target';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import fc from 'fast-check';
import type { Survey, Visit } from './crate-search';
import { surveyed } from './crate-search';
import { sokobanDefinition } from './sokoban-guide';
import type { Warehouse } from './warehouse';
import { isStored, isWay, step, warehouseOf } from './warehouse';
import { madeWarehouse } from './warehouse-boards';

type Known = {
  readonly rows: readonly string[];
  readonly board: SokobanBoard;
  readonly survey: Survey;
};
type Played = {
  readonly warehouse: Warehouse;
  readonly moves: number;
  readonly pushes: number;
};

export type SokobanSolvers = {
  readonly search: typeof solveSokoban;
  readonly byPushes: typeof solveSokobanByPushes;
  readonly fewestMoves: typeof solveSokobanOptimalMoves;
  readonly deadlock: typeof analyzeSokobanDeadlock;
  readonly check: typeof checkSokobanBoardSolvability;
  readonly hint: (definition: string, state: string) => string | null;
};

const PLENTY = 200_000;
const WEIGHTS = [1, 3, 5] as const;
const MOST_HINTS = 300;
const BASIS =
  'product/games/sokoban/specs/move-and-push.feature and complete-puzzles.feature, searched exhaustively';

export const SHIPPED_SOLVERS: SokobanSolvers = {
  search: solveSokoban,
  byPushes: solveSokobanByPushes,
  fewestMoves: solveSokobanOptimalMoves,
  deadlock: analyzeSokobanDeadlock,
  check: checkSokobanBoardSolvability,
  hint: (definition, state) =>
    sokobanPuzzleContent.hint?.(definition, state) ?? null,
};

function cellOf(at: number, width: number) {
  return { x: columnOf(at, width), y: rowOf(at, width) };
}

function boardOf({ width, squares, worker, crates }: Warehouse): SokobanBoard {
  return {
    width,
    height: rowOf(squares.length, width),
    squares: [...squares].map((square) =>
      square === '#'
        ? 'wall'
        : square === '.'
          ? 'goal'
          : square === '~'
            ? 'outside'
            : 'floor'
    ),
    worker: cellOf(worker, width),
    crates: crates.map((at) => cellOf(at, width)),
  };
}

const KNOWN = new WeakMap<readonly number[], Known>();

function known(shape: readonly number[]): Known {
  const earlier = KNOWN.get(shape);
  if (earlier !== undefined) return earlier;
  const { rows } = madeWarehouse(shape);
  const warehouse = warehouseOf(rows);
  const found = {
    rows,
    board: boardOf(warehouse),
    survey: surveyed(warehouse),
  };
  KNOWN.set(shape, found);
  return found;
}

function broken(claim: string, { rows }: Known, evidence: string): never {
  throw new BrokenContract(claim, `${evidence}; board ${JSON.stringify(rows)}`);
}

function playedOut(from: Warehouse, actions: Iterable<string>): Played | null {
  let warehouse = from;
  let moves = 0;
  let pushes = 0;
  for (const action of actions) {
    const after = isWay(action) ? step(warehouse, action) : 'blocked';
    if (typeof after === 'string') return null;
    warehouse = after.warehouse;
    moves += 1;
    pushes += Number(after.pushed);
  }
  return { warehouse, moves, pushes };
}

function mustSolve(
  found: Known,
  name: string,
  actions: Iterable<string>
): Played {
  const played = playedOut(found.survey.start.warehouse, actions);
  if (played === null || !isStored(played.warehouse))
    return broken('a solver gives a solution that does not work', found, name);
  return played;
}

function solutionsWork(solvers: SokobanSolvers, found: Known): void {
  const search = solvers.search(found.board, { maxStates: PLENTY });
  if (search.status === 'solved') mustSolve(found, 'search', search.actions);
  for (const weight of WEIGHTS) {
    const solved = solvers.byPushes(found.board, {
      maxExpansions: PLENTY,
      weight,
    });
    if (solved.status !== 'solved') continue;
    const played = mustSolve(found, `pushes ${String(weight)}`, solved.moves);
    if (played.pushes !== solved.pushes)
      broken(
        'a solution counts its pushes wrongly',
        found,
        `${String(solved.pushes)} instead of ${String(played.pushes)}`
      );
  }
}

function solversDecideRightly(solvers: SokobanSolvers, found: Known): void {
  const solvable = found.survey.fewestMoves !== null;
  const search = solvers.search(found.board, { maxStates: PLENTY });
  const answers = [
    ['search', search.status === 'solved'],
    ...WEIGHTS.map(
      (weight) =>
        [
          `pushes ${String(weight)}`,
          solvers.byPushes(found.board, { maxExpansions: PLENTY, weight })
            .status === 'solved',
        ] as const
    ),
  ] as const;
  const wrong = answers.find(([, solved]) => solved !== solvable);
  if (wrong !== undefined)
    broken(
      solvable
        ? 'a solver finds no solution for a board that has one'
        : 'a solver solves a board that has no solution',
      found,
      wrong[0]
    );
}

function bestNumbersAreExact(solvers: SokobanSolvers, found: Known): void {
  const { fewestMoves, fewestPushes } = found.survey;
  const search = solvers.search(found.board, { maxStates: PLENTY });
  const pushes = solvers.byPushes(found.board, {
    maxExpansions: PLENTY,
    weight: 1,
  });
  const given = {
    moves: solvers.fewestMoves(found.board, { maxExpansions: PLENTY }),
    searched: search.status === 'solved' ? search.actions.length : null,
    pushes: pushes.status === 'solved' ? pushes.pushes : null,
  };
  if (given.moves !== fewestMoves || given.searched !== fewestMoves)
    broken(
      'the best number of moves is not the smallest possible one',
      found,
      `${String(given.moves)} and ${String(given.searched)} instead of ${String(fewestMoves)}`
    );
  if (given.pushes !== fewestPushes)
    broken(
      'the best number of pushes is not the smallest possible one',
      found,
      `${String(given.pushes)} instead of ${String(fewestPushes)}`
    );
}

function lostPositionsAreLost(solvers: SokobanSolvers, found: Known): void {
  const { board, survey } = found;
  for (const visit of survey.finishing) {
    const { width, worker, crates } = visit.warehouse;
    const position = {
      worker: cellOf(worker, width),
      crates: crates.map((at) => cellOf(at, width)),
    };
    const report = solvers.deadlock(board, position);
    if (report.deadlocked)
      broken(
        'a position that can still be solved counts as lost',
        found,
        `${JSON.stringify(position)} as ${String(report.kind)}`
      );
  }
}

function boardsAreCheckedRightly(solvers: SokobanSolvers, found: Known): void {
  const { fewestMoves, fewestPushes } = found.survey;
  const checked = solvers.check(found.board);
  if (checked.status === 'inconclusive') return;
  const says = `${checked.status} instead of ${fewestMoves === null ? 'unsolvable' : 'solvable'}`;
  if ((checked.status === 'solvable') !== (fewestMoves !== null))
    broken('the builder misjudges whether a board can be solved', found, says);
  if (checked.status !== 'solvable') return;
  if (checked.optimalMoves !== null && checked.optimalMoves !== fewestMoves)
    broken(
      'the builder shows a wrong best number of moves',
      found,
      `${String(checked.optimalMoves)} instead of ${String(fewestMoves)}`
    );
  if (checked.pushes < (fewestPushes ?? 0) || checked.pushes > checked.moves)
    broken(
      'the builder shows an impossible number of pushes',
      found,
      `${String(checked.pushes)} pushes in ${String(checked.moves)} moves, at least ${String(fewestPushes)} are needed`
    );
}

function stateOf({ warehouse, moves }: Visit): string {
  const { width, worker, crates } = warehouse;
  const place = (at: number): readonly number[] => [
    columnOf(at, width),
    rowOf(at, width),
  ];
  return JSON.stringify({
    worker: place(worker),
    crates: crates.map(place),
    moves,
    pushes: 0,
  });
}

function hintsAreRight(
  solvers: SokobanSolvers,
  found: Known,
  pick: number
): void {
  const { rows, survey } = found;
  const definition = sokobanDefinition(rows);
  const from = chosen(survey.visits, pick);
  const first = solvers.hint(definition, stateOf(from));
  if (isStored(from.warehouse)) return;
  if (!survey.finishing.has(from)) {
    if (first !== null)
      broken(
        'a hint is given for a position that cannot be solved',
        found,
        `${first} at ${stateOf(from)}`
      );
    return;
  }
  let position = from.warehouse;
  for (let given = 0; given < MOST_HINTS; given += 1) {
    if (isStored(position)) return;
    const hint = solvers.hint(
      definition,
      stateOf({ ...from, warehouse: position, moves: from.moves + given })
    );
    const after = playedOut(position, hint ?? 'none');
    if (after === null)
      return broken(
        'a position that can be solved gets no playable hint',
        found,
        `${String(hint)} at ${stateOf(from)}`
      );
    position = after.warehouse;
  }
  broken('following the hints never solves the board', found, stateOf(from));
}

function turned(rows: readonly string[]): readonly string[] {
  return [...String(rows[0])].map((_, column) =>
    rows.map((row) => row.charAt(column)).join('')
  );
}

function turnedBoardsAgree(solvers: SokobanSolvers, found: Known): void {
  const mirrored = found.rows.map((row) => [...row].reverse().join(''));
  for (const rows of [mirrored, turned(found.rows), turned(mirrored)]) {
    const moves = solvers.fewestMoves(boardOf(warehouseOf(rows)), {
      maxExpansions: PLENTY,
    });
    if (moves !== found.survey.fewestMoves)
      broken(
        'a turned or mirrored board has another best number of moves',
        found,
        `${String(moves)} instead of ${String(found.survey.fewestMoves)} for ${JSON.stringify(rows)}`
      );
  }
}

type Law = {
  readonly id: string;
  readonly contract: string;
  readonly check: (solvers: SokobanSolvers, found: Known, pick: number) => void;
};

const LAWS: readonly Law[] = [
  {
    id: 'sokoban.solutions-can-be-played',
    contract:
      'A solution given by a solver can be played, stores every crate and counts its pushes truly.',
    check: solutionsWork,
  },
  {
    id: 'sokoban.solvers-decide-rightly',
    contract:
      'With enough room to search, a solver finds a solution exactly when there is one.',
    check: solversDecideRightly,
  },
  {
    id: 'sokoban.best-numbers-are-exact',
    contract:
      'The best numbers of moves and pushes are the smallest possible ones.',
    check: bestNumbersAreExact,
  },
  {
    id: 'sokoban.lost-positions-are-lost',
    contract: 'A position reported as lost can no longer be solved.',
    check: lostPositionsAreLost,
  },
  {
    id: 'sokoban.boards-are-checked-rightly',
    contract:
      'The builder tells whether a board can be solved, and with which numbers of moves and pushes.',
    check: boardsAreCheckedRightly,
  },
  {
    id: 'sokoban.hints-solve-what-can-be-solved',
    contract:
      'A position gets a hint exactly when it can be solved, and the hints solve it.',
    check: hintsAreRight,
  },
  {
    id: 'sokoban.turned-boards-agree',
    contract:
      'A turned or mirrored board needs the same number of moves as the original.',
    check: turnedBoardsAgree,
  },
];

function lawInvariant(
  solvers: SokobanSolvers,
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
      check(solvers, known(shape), shape.at(-1) ?? 0);
    },
  };
}

export function sokobanSolverTarget(
  solvers: SokobanSolvers,
  suffix = ''
): ScenarioTarget {
  const definition: PropertyDefinition<number[]> = {
    id: `games/sokoban/solvers${suffix}`,
    title:
      'sokoban: solvers, hints and the board check against exhaustive search',
    domain: 'gameplay',
    sources: [
      'product/game-catalog/puzzle-models-harness',
      'product/games/sokoban/sokoban-shared',
      'product/games/sokoban/sokoban-mechanics-shared',
    ],
    mechanisms: ['property-based', 'model-based', 'metamorphic'],
    input: fc.array(fc.nat({ max: 999 }), { minLength: 8, maxLength: 60 }),
    isInput: (value): value is number[] =>
      Array.isArray(value) && value.every((part) => typeof part === 'number'),
    invariants: LAWS.map((law) => lawInvariant(solvers, law)),
    features: (shape) => {
      const { survey } = known(shape);
      const size = Math.ceil(Math.log2(survey.visits.length));
      return [
        `positions:${String(size)}`,
        `solvable:${String(survey.fewestMoves !== null)}`,
        `pushes:${String(survey.fewestPushes)}`,
        `lost:${String(survey.finishing.size < survey.visits.length)}`,
      ];
    },
  };
  return propertyTarget(definition);
}
