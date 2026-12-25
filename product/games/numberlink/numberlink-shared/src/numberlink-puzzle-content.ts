import type {
  PuzzleChange,
  PuzzleContent,
  PuzzleEvidence,
  PuzzleSolution,
  PuzzleValidation,
} from '@platform/turn-game-shared/puzzle-content';
import { parseNumberlinkAction } from './numberlink-action';
import { crossroads } from './numberlink-crossroads';
import { numberlinkDaily } from './numberlink-daily';
import { decodeNumberlinkDefinition } from './numberlink-definition';
import { routePacks } from './numberlink-routes';
import { solveNumberlink } from './numberlink-solver';
import { findNumberlinkSolution } from './numberlink-solver-fast';
import {
  applyNumberlinkAction,
  connectedPairs,
  decodeNumberlinkState,
  encodeNumberlinkState,
  numberlinkComplete,
} from './numberlink-state';
import { slots } from './numberlink-terrain';
import {
  type Cell,
  cellKey,
  type NumberlinkDefinition,
  type NumberlinkPath,
  type NumberlinkState,
  type Validation,
} from './numberlink-types';

interface NumberlinkMemo {
  board(definition: string): Validation<NumberlinkDefinition>;
  progress(
    board: NumberlinkDefinition,
    state: string
  ): Validation<NumberlinkState>;
  rememberProgress(
    board: NumberlinkDefinition,
    state: string,
    checked: Validation<NumberlinkState>
  ): void;
}

function createNumberlinkMemo(): NumberlinkMemo {
  let lastBoard:
    | { definition: string; checked: Validation<NumberlinkDefinition> }
    | undefined;
  let lastProgress:
    | {
        board: NumberlinkDefinition;
        state: string;
        checked: Validation<NumberlinkState>;
      }
    | undefined;
  return {
    board(definition) {
      if (lastBoard?.definition === definition) return lastBoard.checked;
      const checked = decodeNumberlinkDefinition(definition);
      lastBoard = { definition, checked };
      return checked;
    },
    progress(board, state) {
      if (lastProgress?.board === board && lastProgress.state === state)
        return lastProgress.checked;
      const checked = decodeNumberlinkState(board, state);
      lastProgress = { board, state, checked };
      return checked;
    },
    rememberProgress(board, state, checked) {
      lastProgress = { board, state, checked };
    },
  };
}

function validation<T>(result: Validation<T>): PuzzleValidation {
  return result.valid ? { valid: true } : result;
}

function stateChange(
  memo: NumberlinkMemo,
  definition: NumberlinkDefinition,
  result: Validation<NumberlinkState>
): PuzzleChange {
  if (!result.valid) return { accepted: false, issues: result.issues };
  const state = encodeNumberlinkState(definition, result.value);
  memo.rememberProgress(definition, state, result);
  return { accepted: true, state };
}

function apply(
  memo: NumberlinkMemo,
  definition: string,
  state: string,
  action: string
): PuzzleChange {
  const board = memo.board(definition);
  if (!board.valid) return { accepted: false, issues: board.issues };
  const progress = memo.progress(board.value, state);
  if (!progress.valid) return { accepted: false, issues: progress.issues };
  const played = parseNumberlinkAction(action);
  if (played !== null) {
    const result = applyNumberlinkAction(board.value, progress.value, played);
    if (!result.valid) return stateChange(memo, board.value, result);
    const moves = (progress.value.moves ?? progress.value.paths.length) + 1;
    if (moves === result.value.paths.length)
      return stateChange(memo, board.value, result);
    return stateChange(memo, board.value, {
      valid: true,
      value: { ...result.value, moves },
    });
  }
  return {
    accepted: false,
    issues: [
      {
        code: 'invalid_action',
        message: 'This path cannot be read. Draw the path again.',
      },
    ],
  };
}

function solve(memo: NumberlinkMemo, definition: string): PuzzleSolution {
  const board = memo.board(definition);
  if (!board.valid) return { status: 'invalid', issues: board.issues };
  const result = solveNumberlink(board.value, { checkUniqueness: true });
  if (result.status !== 'solved') return result;
  return {
    status: 'solved',
    state: encodeNumberlinkState(board.value, result.solution),
    uniqueness: result.uniqueness,
  };
}

function samePath(a: readonly Cell[], b: readonly Cell[]): boolean {
  const forward = a.map(cellKey).join('|');
  const drawn = b.map(cellKey);
  return forward === drawn.join('|') || forward === drawn.reverse().join('|');
}

function isCellValue(value: unknown): value is Cell {
  return (
    typeof value === 'object' &&
    value !== null &&
    'x' in value &&
    typeof value.x === 'number' &&
    'y' in value &&
    typeof value.y === 'number'
  );
}

function parseCellList(raw: unknown): readonly Cell[] | null {
  if (!Array.isArray(raw)) return null;
  const cells: Cell[] = [];
  for (const entry of raw) {
    if (!isCellValue(entry)) return null;
    cells.push({ x: entry.x, y: entry.y });
  }
  return cells;
}

function parseBundledPath(raw: string): NumberlinkPath | null {
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('pairId' in parsed) ||
    typeof parsed.pairId !== 'string' ||
    !('cells' in parsed)
  ) {
    return null;
  }
  const cells = parseCellList(parsed.cells);
  return cells === null ? null : { pairId: parsed.pairId, cells };
}

function buildBundledWitnesses(): ReadonlyMap<
  string,
  readonly NumberlinkPath[]
> {
  const bundled = new Map<string, readonly NumberlinkPath[]>();
  for (const puzzle of [crossroads, ...routePacks].flatMap(
    (pack) => pack.puzzles
  )) {
    if (!puzzle.witness?.length) continue;
    const paths = puzzle.witness
      .map(parseBundledPath)
      .filter((entry): entry is NumberlinkPath => entry !== null);
    if (paths.length > 0) bundled.set(puzzle.definition, paths);
  }
  return bundled;
}

function createWitnessStore() {
  const MAX_SOLVED_WITNESSES = 64;
  let bundled: ReadonlyMap<string, readonly NumberlinkPath[]> | undefined;
  const cached = new Map<string, readonly NumberlinkPath[]>();
  return {
    get(definition: string): readonly NumberlinkPath[] | undefined {
      bundled ??= buildBundledWitnesses();
      return bundled.get(definition) ?? cached.get(definition);
    },
    remember(definition: string, paths: readonly NumberlinkPath[]): void {
      if (cached.has(definition)) return;
      if (cached.size >= MAX_SOLVED_WITNESSES) {
        const oldest = cached.keys().next().value;
        if (oldest !== undefined) cached.delete(oldest);
      }
      cached.set(definition, paths);
    },
  };
}

type WitnessStore = ReturnType<typeof createWitnessStore>;

const HINT_NODE_BUDGET = 400;

function solveForHint(board: NumberlinkDefinition): NumberlinkState | null {
  const quick = findNumberlinkSolution(board, HINT_NODE_BUDGET);
  if (quick !== null) return quick;
  const result = solveNumberlink(board);
  return result.status === 'solved' ? result.solution : null;
}

function hint(
  memo: NumberlinkMemo,
  witnesses: WitnessStore,
  definition: string,
  state: string
): string | null {
  const board = memo.board(definition);
  if (!board.valid) return null;
  const progress = memo.progress(board.value, state);
  if (!progress.valid) return null;
  let paths = witnesses.get(definition);
  if (paths === undefined) {
    const solution = solveForHint(board.value);
    if (solution === null) return null;
    paths = solution.paths;
    witnesses.remember(definition, paths);
  }
  const next = paths.find((path: NumberlinkPath) => {
    const drawn = progress.value.paths.find(
      (entry) => entry.pairId === path.pairId
    );
    return drawn === undefined || !samePath(drawn.cells, path.cells);
  });
  return next === undefined
    ? null
    : JSON.stringify({ pairId: next.pairId, cells: next.cells });
}

function complete(
  memo: NumberlinkMemo,
  definition: string,
  state: string
): boolean {
  const board = memo.board(definition);
  if (!board.valid) return false;
  const progress = memo.progress(board.value, state);
  return progress.valid && numberlinkComplete(board.value, progress.value);
}

function validatePublication(
  memo: NumberlinkMemo,
  definition: string,
  evidence?: PuzzleEvidence
): PuzzleValidation {
  const board = memo.board(definition);
  if (!board.valid) return board;
  if (evidence !== undefined)
    return complete(memo, definition, evidence.state)
      ? { valid: true }
      : {
          valid: false,
          issues: [
            {
              code: 'invalid_solution',
              message:
                'Finish a valid playtest before publishing this drawing.',
            },
          ],
        };
  const result = solve(memo, definition);
  if (result.status === 'solved') return { valid: true };
  if (result.status === 'invalid')
    return { valid: false, issues: result.issues };
  return {
    valid: false,
    issues: [
      {
        code: result.status,
        message:
          result.status === 'unsolvable'
            ? 'No solution connects these endpoints and covers every cell. Edit the drawing.'
            : 'The search could not prove a solution. Finish a playtest and publish that proof.',
      },
    ],
  };
}

function statistics(
  memo: NumberlinkMemo,
  definition: string,
  state: string
): Record<string, number> {
  const board = memo.board(definition);
  if (!board.valid) return {};
  const progress = memo.progress(board.value, state);
  if (!progress.valid) return {};
  const coveredCells = progress.value.paths.reduce(
    (total, path) => total + path.cells.length,
    0
  );
  const totalCells = slots(board.value);
  const fillPercent =
    totalCells === 0 ? 0 : Math.floor((100 * coveredCells) / totalCells);
  return {
    fillPercent,
    connectedPairs: connectedPairs(board.value, progress.value).length,
    totalPairs: board.value.pairs.length,
    coveredCells,
    totalCells,
  };
}

function createNumberlinkPuzzleContent(memo: NumberlinkMemo): PuzzleContent {
  const witnesses = createWitnessStore();
  return {
    rulesVersion: 1,
    daily: numberlinkDaily,
    starterPacks: [crossroads, ...routePacks],
    history: 'snapshots',
    moveTarget: (definition, state) => {
      const board = memo.board(definition);
      if (!board.valid) return null;
      const saved = memo.progress(board.value, state);
      if (!saved.valid) return null;
      return {
        moves: Math.max(saved.value.moves ?? 0, saved.value.paths.length),
        optimalMoves: board.value.pairs.length,
      };
    },
    rules: {
      validateDefinition: (definition) => validation(memo.board(definition)),
      initial: (definition) => {
        const board = memo.board(definition);
        return board.valid
          ? stateChange(memo, board.value, {
              valid: true,
              value: { paths: [] },
            })
          : { accepted: false, issues: board.issues };
      },
      validateState: (definition, state) => {
        const board = memo.board(definition);
        return board.valid
          ? validation(memo.progress(board.value, state))
          : board;
      },
      apply: (definition, state, action) =>
        apply(memo, definition, state, action),
      complete: (definition, state) => complete(memo, definition, state),
    },
    solver: { solve: (definition) => solve(memo, definition) },
    hint: (definition, state) => hint(memo, witnesses, definition, state),
    validatePublication: (definition, evidence) =>
      validatePublication(memo, definition, evidence),
    statistics: (definition, state) => statistics(memo, definition, state),
  };
}

const reader = createNumberlinkMemo();

export const numberlinkPuzzleContent = createNumberlinkPuzzleContent(reader);

export function readNumberlinkInput(definition: string, state: string) {
  const board = reader.board(definition);
  if (!board.valid) return null;
  const saved = reader.progress(board.value, state);
  return saved.valid ? { definition: board.value, state: saved.value } : null;
}
