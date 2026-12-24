import type {
  NumberlinkDefinition,
  NumberlinkPath,
} from '@product/numberlink-shared/numberlink-types';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import {
  numberlinkDefinitionUnchanged,
  numberlinkPathsUnchanged,
  numberlinkStatus,
} from './numberlink-observations';
import type { NumberlinkHarness } from './numberlink-system';
import {
  brokenRules,
  cellAt,
  describedThreads,
  drawnThrough,
  isFinished,
  type Thread,
  type ThreadBoard,
} from './threads';

export function threadBoardOf({
  width,
  height,
  pairs,
}: NumberlinkDefinition): ThreadBoard {
  const board: ThreadBoard = { width, height, ends: new Map() };
  return {
    ...board,
    ends: new Map(
      pairs.map(({ id, endpoints: [a, b] }) => [
        id,
        [cellAt(board, a), cellAt(board, b)],
      ])
    ),
  };
}

export function threadsOf(
  board: ThreadBoard,
  paths: readonly NumberlinkPath[]
): readonly Thread[] {
  return paths.map(({ pairId, cells }) => ({
    pair: pairId,
    cells: cells.map((place) => cellAt(board, place)),
  }));
}

export function checkDrawing(s: NumberlinkHarness): void {
  if (!numberlinkDefinitionUnchanged(s))
    throw new BrokenContract('Drawing changed the puzzle', s.original);
  if (s.refusal !== null && !numberlinkPathsUnchanged(s))
    throw new BrokenContract('A refused stroke changed the drawing', s.refusal);
  const board = threadBoardOf(s.definition);
  const threads = threadsOf(board, s.state.paths);
  if (isFinished(board, threads) !== numberlinkStatus(s).complete)
    throw new BrokenContract(
      'Completion disagrees with coverage and endpoints',
      describedThreads(board, threads)
    );
  checkStroke(s, board, threads);
}

function checkStroke(
  s: NumberlinkHarness,
  board: ThreadBoard,
  threads: readonly Thread[]
): void {
  if (s.stroke === null) {
    if (threads.length > 0)
      throw new BrokenContract(
        'An empty board kept a path',
        describedThreads(board, threads)
      );
    return;
  }
  if (s.definition.gates || s.definition.locks) return;
  const { pairId, cells } = s.stroke;
  const issues = brokenRules(board, pairId, cells);
  if (s.refusal !== null ? !issues.includes(s.refusal) : issues.length > 0)
    throw new BrokenContract(
      'The stroke was judged incorrectly',
      JSON.stringify({ issues, refusal: s.refusal })
    );
  if (s.refusal !== null) return;
  const expected = drawnThrough(threadsOf(board, s.prior.paths), {
    pair: pairId,
    cells: cells.map((cell) => cellAt(board, cell)),
  });
  if (describedThreads(board, threads) !== describedThreads(board, expected))
    throw new BrokenContract(
      'Drawing replaced the wrong cells',
      JSON.stringify({ expected, threads })
    );
}
