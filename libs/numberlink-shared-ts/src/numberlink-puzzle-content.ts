import type {
  BundledPuzzlePack,
  PuzzleChange,
  PuzzleContent,
  PuzzleEvidence,
  PuzzleSolution,
  PuzzleValidation,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { parseNumberlinkAction } from './numberlink-action';
import {
  numberlinkCatalogPacks,
  numberlinkImportedPacks,
} from './numberlink-catalog';
import { crossroads } from './numberlink-crossroads';
import { decodeNumberlinkDefinition } from './numberlink-definition';
import { solveNumberlink } from './numberlink-solver';
import { findNumberlinkSolution } from './numberlink-solver-fast';
import {
  applyNumberlinkAction,
  connectedPairs,
  decodeNumberlinkState,
  encodeNumberlinkState,
  numberlinkComplete,
} from './numberlink-state';
import { forcedExit, slots } from './numberlink-terrain';
import {
  type Cell,
  cellKey,
  type NumberlinkDefinition,
  type NumberlinkPath,
  type NumberlinkState,
  sameCell,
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
  if (played !== null)
    return stateChange(
      memo,
      board.value,
      applyNumberlinkAction(board.value, progress.value, played)
    );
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

function addPackWitnesses(
  bundled: Map<string, readonly NumberlinkPath[]>,
  pack: BundledPuzzlePack
): void {
  for (const puzzle of pack.puzzles) {
    if (!puzzle.witness?.length || bundled.has(puzzle.definition)) continue;
    const paths = puzzle.witness
      .map(parseBundledPath)
      .filter((entry): entry is NumberlinkPath => entry !== null);
    if (paths.length > 0) bundled.set(puzzle.definition, paths);
  }
}

function buildBundledWitnesses(): ReadonlyMap<
  string,
  readonly NumberlinkPath[]
> {
  const bundled = new Map<string, readonly NumberlinkPath[]>();
  const packs: readonly BundledPuzzlePack[] = [
    crossroads,
    ...numberlinkCatalogPacks,
    ...numberlinkImportedPacks,
  ];
  for (const pack of packs) addPackWitnesses(bundled, pack);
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

function commonPrefixLength(
  target: readonly Cell[],
  drawn: readonly Cell[]
): number {
  let matched = 0;
  for (let i = 0; i < drawn.length && i < target.length; i += 1) {
    const a = target[i];
    const b = drawn[i];
    if (a === undefined || b === undefined || !sameCell(a, b)) break;
    matched += 1;
  }
  return matched;
}

function orientWitnessPath(
  witness: readonly Cell[],
  drawn: readonly Cell[]
): { readonly oriented: readonly Cell[]; readonly prefix: number } {
  const forwardPrefix = commonPrefixLength(witness, drawn);
  const reversed = [...witness].reverse();
  const reversePrefix = commonPrefixLength(reversed, drawn);
  return reversePrefix > forwardPrefix
    ? { oriented: reversed, prefix: reversePrefix }
    : { oriented: witness, prefix: forwardPrefix };
}

function nextStepCells(
  board: NumberlinkDefinition,
  progress: NumberlinkState,
  target: NumberlinkPath,
  drawn: NumberlinkPath | undefined
): readonly Cell[] {
  const existing = drawn?.cells ?? [];
  const { oriented, prefix } = orientWitnessPath(target.cells, existing);
  if (oriented.length <= 2) return oriented;
  let endIndex = Math.min(oriented.length - 1, Math.max(1, prefix));
  for (let i = 0; i < oriented.length && endIndex < oriented.length - 1; i++) {
    const endCell = oriented[endIndex];
    if (
      endCell === undefined ||
      forcedExit(board, oriented[endIndex - 1], endCell) === undefined
    )
      break;
    endIndex += 1;
  }
  for (let i = endIndex; i < oriented.length; i += 1) {
    const candidate = oriented.slice(0, i + 1);
    if (
      applyNumberlinkAction(board, progress, {
        pairId: target.pairId,
        cells: candidate,
      }).valid
    ) {
      return candidate;
    }
  }
  return oriented;
}

function pickHintPath(
  paths: readonly NumberlinkPath[],
  progress: NumberlinkState
): {
  readonly target: NumberlinkPath;
  readonly drawn: NumberlinkPath | undefined;
} | null {
  const byPair = new Map(progress.paths.map((entry) => [entry.pairId, entry]));
  for (const path of paths) {
    const drawn = byPair.get(path.pairId);
    if (
      drawn !== undefined &&
      drawn.cells.length > 0 &&
      !samePath(drawn.cells, path.cells) &&
      orientWitnessPath(path.cells, drawn.cells).prefix === drawn.cells.length
    ) {
      return { target: path, drawn };
    }
  }
  const next = paths.find((path) => {
    const drawn = byPair.get(path.pairId);
    return drawn === undefined || !samePath(drawn.cells, path.cells);
  });
  return next === undefined
    ? null
    : { target: next, drawn: byPair.get(next.pairId) };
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
  if (numberlinkComplete(board.value, progress.value)) return null;
  let paths = witnesses.get(definition);
  if (paths === undefined) {
    const solution = solveForHint(board.value);
    if (solution === null) return null;
    paths = solution.paths;
    witnesses.remember(definition, paths);
  }
  const chosen = pickHintPath(paths, progress.value);
  if (chosen === null) return null;
  return JSON.stringify({
    pairId: chosen.target.pairId,
    cells: nextStepCells(
      board.value,
      progress.value,
      chosen.target,
      chosen.drawn
    ),
  });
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
  return {
    connectedPairs: connectedPairs(board.value, progress.value).length,
    totalPairs: board.value.pairs.length,
    coveredCells: progress.value.paths.reduce(
      (total, path) => total + path.cells.length,
      0
    ),
    totalCells: slots(board.value),
  };
}

function createNumberlinkPuzzleContent(): PuzzleContent {
  const memo = createNumberlinkMemo();
  const witnesses = createWitnessStore();
  return {
    rulesVersion: 1,
    starterPacks: [crossroads],
    history: 'snapshots',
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

export const numberlinkPuzzleContent: PuzzleContent =
  createNumberlinkPuzzleContent();
