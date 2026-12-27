import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { NumberlinkSolvers } from '@product/puzzle-models-harness/numberlink-solvers';
import {
  numberlinkSolverTarget,
  SHIPPED_THREAD_SOLVERS,
} from '@product/puzzle-models-harness/numberlink-solvers';
import type { SokobanSolvers } from '@product/puzzle-models-harness/sokoban-solvers';
import {
  SHIPPED_SOLVERS,
  sokobanSolverTarget,
} from '@product/puzzle-models-harness/sokoban-solvers';
import type { ChessJudge } from '../src/chess-judge';
import { chessPuzzleTarget, SHIPPED_JUDGE } from '../src/chess-judge';

type Mistake<Parts> = readonly [
  name: string,
  breaks: string,
  fault: Partial<Parts>,
];

const crates = SHIPPED_SOLVERS;
const threads = SHIPPED_THREAD_SOLVERS;
const chess = SHIPPED_JUDGE;

const SOKOBAN: readonly Mistake<SokobanSolvers>[] = [
  [
    'a crate solver that leaves out the last move',
    'sokoban.solutions-can-be-played',
    {
      byPushes: (board, options) => {
        const solved = crates.byPushes(board, options);
        return solved.status === 'solved'
          ? { ...solved, moves: solved.moves.slice(0, -1) }
          : solved;
      },
    },
  ],
  [
    'a crate solver that gives up on several crates',
    'sokoban.solvers-decide-rightly',
    {
      byPushes: (board, options) =>
        board.crates.length > 1
          ? { status: 'unsolved' }
          : crates.byPushes(board, options),
    },
  ],
  [
    'a best number of moves that is one too large',
    'sokoban.best-numbers-are-exact',
    {
      fewestMoves: (board, options) => {
        const moves = crates.fewestMoves(board, options);
        return moves === null || moves < 4 ? moves : moves + 1;
      },
    },
  ],
  [
    'a deadlock check that gives up on crates beside a wall',
    'sokoban.lost-positions-are-lost',
    {
      deadlock: (board, position) => {
        const report = crates.deadlock(board, position);
        const beside = position.crates.some(
          ({ x, y }) => y === 0 && board.squares[x] !== 'goal'
        );
        return beside ? { ...report, deadlocked: true } : report;
      },
    },
  ],
  [
    'a board check that counts every move as a push',
    'sokoban.boards-are-checked-rightly',
    {
      check: (board, options) => {
        const checked = crates.check(board, options);
        return checked.status === 'solvable'
          ? { ...checked, pushes: checked.moves + 1 }
          : checked;
      },
    },
  ],
  [
    'crate hints that always say up',
    'sokoban.hints-solve-what-can-be-solved',
    { hint: () => 'u' },
  ],
  [
    'a solver that prefers wide boards',
    'sokoban.turned-boards-agree',
    {
      fewestMoves: (board, options) => {
        const moves = crates.fewestMoves(board, options);
        return moves === null || board.width >= board.height
          ? moves
          : moves + 2;
      },
    },
  ],
];

const NUMBERLINK: readonly Mistake<NumberlinkSolvers>[] = [
  [
    'a path solver that leaves out a path',
    'numberlink.solutions-follow-the-rules',
    {
      quick: (board, budget) => {
        const solved = threads.quick(board, budget);
        return solved === null || solved.paths.length < 2
          ? solved
          : { ...solved, paths: solved.paths.slice(1) };
      },
    },
  ],
  [
    'a path solver that gives up on four pairs',
    'numberlink.the-solver-decides-rightly',
    {
      solve: (definition) =>
        definition.split('"id"').length > 4
          ? { status: 'unsolvable' }
          : threads.solve(definition),
    },
  ],
  [
    'a path solver that takes every solution for the only one',
    'numberlink.uniqueness-is-exact',
    {
      solve: (definition) => {
        const solved = threads.solve(definition);
        return solved.status === 'solved'
          ? { ...solved, uniqueness: 'unique' }
          : solved;
      },
    },
  ],
  [
    'path hints that stop after the first pair',
    'numberlink.hints-finish-the-drawing',
    {
      hint: (definition, state) =>
        state.includes('"pairId":"1"') ? null : threads.hint(definition, state),
    },
  ],
  [
    'a path check that calls every open pair cut off',
    'numberlink.cut-off-pairs-are-cut-off',
    {
      check: (board, state) => {
        const check = threads.check(board, state);
        return check.kind === 'clear'
          ? { kind: 'blocked', pair: board.pairs[0]?.label ?? '1' }
          : check;
      },
    },
  ],
  [
    'a path solver that dislikes pairs starting on the right',
    'numberlink.mirrored-boards-agree',
    {
      solve: (definition) => {
        const [, column = '0'] =
          /"endpoints":\[\{"x":(\d)/.exec(definition) ?? [];
        return Number(column) > 0 && definition.includes('"width":4')
          ? { status: 'unsolvable' }
          : threads.solve(definition);
      },
    },
  ],
];

const CHESS: readonly Mistake<ChessJudge>[] = [
  [
    'a chess judge that accepts only the line itself',
    'chess-puzzle.answers-are-judged-by-the-rules',
    {
      judge: (args) => {
        const verdict = chess.judge(args);
        return verdict.kind === 'correct' && verdict.via === 'transposition'
          ? { kind: 'wrong', action: verdict.action, label: verdict.label }
          : verdict;
      },
    },
  ],
  [
    'a chess judge that lets the opponent skip the reply',
    'chess-puzzle.the-line-goes-on-after-a-right-answer',
    {
      advance: (_game, index, { position, ends }) => ({
        position,
        idx: index + 2,
        solved: ends,
      }),
    },
  ],
  [
    'a chess record that rejects a complete solution',
    'chess-puzzle.the-same-answers-solve-it-again',
    { solves: () => false },
  ],
  [
    'a chess record that is solved by its first answer',
    'chess-puzzle.the-same-answers-solve-it-again',
    { solves: ({ actions }) => actions.length > 0 },
  ],
];

const crateSolvers = sokobanSolverTarget(crates);
const threadSolvers = numberlinkSolverTarget(threads);
const chessJudge = chessPuzzleTarget(chess);

export const SOLVER_DEFECTS: readonly KnownDefect[] = [
  ...SOKOBAN.map(([name, breaks, fault]) => ({
    name,
    breaks,
    faulty: sokobanSolverTarget({ ...crates, ...fault }, '@defect'),
    correct: crateSolvers,
  })),
  ...NUMBERLINK.map(([name, breaks, fault]) => ({
    name,
    breaks,
    faulty: numberlinkSolverTarget({ ...threads, ...fault }, '@defect'),
    correct: threadSolvers,
  })),
  ...CHESS.map(([name, breaks, fault]) => ({
    name,
    breaks,
    faulty: chessPuzzleTarget({ ...chess, ...fault }, '@defect'),
    correct: chessJudge,
  })),
];
