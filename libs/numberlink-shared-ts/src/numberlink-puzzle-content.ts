import type {
  PuzzleQualityFinding,
  PuzzleQualityRule,
  QualityPack,
  QualityPackEntry,
} from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import type {
  PuzzleChange,
  PuzzleContent,
  PuzzleEvidence,
  PuzzleSolution,
  PuzzleValidation,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { parseNumberlinkAction } from './numberlink-action';
import { crossroads } from './numberlink-crossroads';
import { decodeNumberlinkDefinition } from './numberlink-definition';
import { parseNumberlinkNotation } from './numberlink-notation';
import { analyzeGridQuality } from './numberlink-path-validation';
import { solveNumberlink } from './numberlink-solver';
import {
  applyNumberlinkAction,
  connectedPairs,
  decodeNumberlinkState,
  encodeNumberlinkState,
  numberlinkComplete,
} from './numberlink-state';
import { numberlinkSymmetryKey } from './numberlink-symmetry';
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

function hint(
  memo: NumberlinkMemo,
  definition: string,
  state: string
): string | null {
  const board = memo.board(definition);
  if (!board.valid) return null;
  const progress = memo.progress(board.value, state);
  if (!progress.valid) return null;
  const result = solveNumberlink(board.value);
  if (result.status !== 'solved') return null;
  const next = result.solution.paths.find((path: NumberlinkPath) => {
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
  return {
    connectedPairs: connectedPairs(board.value, progress.value).length,
    coveredCells: progress.value.paths.reduce(
      (total, path) => total + path.cells.length,
      0
    ),
  };
}

const NUMBERLINK_QUALITY_RULES: readonly PuzzleQualityRule[] = [
  {
    id: 'NL-FULL-COVERAGE',
    pillar: 'minimality',
    scope: 'game',
    title: 'Full grid coverage',
    requirement: 'All reachable cells belong to a solved path.',
    remedy: 'Set coverage to all and supply a full-coverage witness.',
  },
  {
    id: 'NL-PATH-CLEAN',
    pillar: 'minimality',
    scope: 'game',
    title: 'No adjacent endpoints or self-touching paths',
    requirement: 'No adjacent same-pair endpoints or shortcut touches.',
    remedy: 'Regenerate or replace the board with a clean layout.',
  },
  {
    id: 'NL-WEAVING-DEPTH',
    pillar: 'authenticity',
    scope: 'game',
    title: 'Non-trivial turns and detour depth',
    requirement: 'Detour >= 2 and turns >= (area < 25 ? 3 : pairs).',
    remedy: 'Replace straight-line layouts with weaving paths.',
  },
  {
    id: 'NL-SYMMETRY-UNIQUE',
    pillar: 'minimality',
    scope: 'game',
    title: 'No dihedral or relabeled duplicates',
    requirement: 'Unique under 8-way dihedral symmetry and relabeling.',
    remedy: 'Replace duplicate symmetric boards with fresh layouts.',
  },
  {
    id: 'NL-UNIQUE-SOLUTION',
    pillar: 'uniqueness',
    scope: 'game',
    title: 'Unique solution guaranteed',
    requirement: 'Small (<= 36 cells) and terrain boards have one solution.',
    remedy: 'Replace boards with multiple solutions or solver timeouts.',
  },
  {
    id: 'NL-WITHIN-PACK-PROGRESSION',
    pillar: 'progression',
    scope: 'game',
    title: 'Monotonic within-pack progression',
    requirement: 'Plain packs increase monotonically in area and turns.',
    remedy: 'Sort plain pack puzzles by (area, turns, detour, pairs).',
  },
];

function addNlFinding(
  findings: PuzzleQualityFinding[],
  rule: string,
  target: string,
  message: string
): void {
  const match = NUMBERLINK_QUALITY_RULES.find((item) => item.id === rule);
  findings.push({
    rule,
    target,
    message,
    remedy: match?.remedy ?? 'Fix the puzzle quality violation.',
  });
}

function gridSolutionFromWitness(
  puzzle: QualityPackEntry,
  width: number,
  height: number
): string | null {
  const rows = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ' ')
  );
  for (const raw of puzzle.witness) {
    const action = parseNumberlinkAction(raw);
    if (!action) return null;
    for (const cell of action.cells) {
      const row = rows[cell.y];
      if (!row || row[cell.x] !== ' ') return null;
      row[cell.x] = action.pairId;
    }
  }
  return rows.map((row) => row.join('')).join('/');
}

function isPlainBoard(b: NumberlinkDefinition): boolean {
  return (
    (b.holes?.length ?? 0) === 0 &&
    (b.walls?.length ?? 0) === 0 &&
    (b.bridges?.length ?? 0) === 0 &&
    (b.portals?.length ?? 0) === 0 &&
    b.hex !== true
  );
}

type PlainCursor = { readonly area: number; readonly turns: number };

function recordPlainProgress(
  target: string,
  metric: PlainCursor,
  prev: PlainCursor,
  findings: PuzzleQualityFinding[]
): PlainCursor {
  const regressed =
    metric.area < prev.area ||
    (metric.area === prev.area && metric.turns < prev.turns);
  if (regressed) {
    addNlFinding(
      findings,
      'NL-WITHIN-PACK-PROGRESSION',
      target,
      `Metric (${metric.area}, ${metric.turns}) regressed below (${prev.area}, ${prev.turns})`
    );
  }
  return metric;
}

function checkPlainBoardQuality(
  puzzle: QualityPackEntry,
  target: string,
  prev: PlainCursor,
  findings: PuzzleQualityFinding[]
): PlainCursor {
  const notation = parseNumberlinkNotation(puzzle.definition);
  if (!notation.valid) return prev;
  const { width, height } = notation.value;
  const sol = gridSolutionFromWitness(puzzle, width, height);
  const grid = sol ? analyzeGridQuality(puzzle.definition, sol) : null;
  if (grid && grid.clean) {
    return recordPlainProgress(
      target,
      { area: width * height, turns: grid.turns },
      prev,
      findings
    );
  }
  const turns = grid ? grid.turns : 0;
  const detour = grid ? grid.detour : 0;
  addNlFinding(
    findings,
    turns > 0 ? 'NL-WEAVING-DEPTH' : 'NL-PATH-CLEAN',
    target,
    `Plain quality failed (turns=${turns}, detour=${detour})`
  );
  return prev;
}

function recordSymmetryKey(
  definition: string,
  target: string,
  seenKeys: Map<string, string>,
  findings: PuzzleQualityFinding[]
): void {
  const notation = parseNumberlinkNotation(definition);
  if (!notation.valid) return;
  const key = numberlinkSymmetryKey(notation.value);
  const prevId = seenKeys.get(key);
  if (prevId !== undefined) {
    addNlFinding(
      findings,
      'NL-SYMMETRY-UNIQUE',
      target,
      `Duplicate of ${prevId}`
    );
    return;
  }
  seenKeys.set(key, target);
}

function checkUniquenessAndCoverage(
  board: NumberlinkDefinition,
  kind: 'plain' | 'terrain',
  target: string,
  findings: PuzzleQualityFinding[]
): void {
  if (board.coverage !== 'all') {
    addNlFinding(findings, 'NL-FULL-COVERAGE', target, 'Coverage is not all');
  }
  if (board.width * board.height > 36 && kind === 'plain') return;
  const res = solveNumberlink(board, {
    checkUniqueness: true,
    maxNodes: 50_000,
  });
  if (res.status !== 'solved' || res.uniqueness !== 'unique') {
    addNlFinding(
      findings,
      'NL-UNIQUE-SOLUTION',
      target,
      `Solver failed uniqueness (status=${res.status})`
    );
  }
}

function assessNumberlinkCatalog(
  packs: readonly QualityPack[]
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  const seenKeys = new Map<string, string>();
  for (const pack of packs) {
    let prev: PlainCursor = { area: 0, turns: 0 };
    for (const puzzle of pack.puzzles) {
      const target = `${pack.id}/${puzzle.id}`;
      const board = decodeNumberlinkDefinition(puzzle.definition);
      if (!board.valid) continue;
      const kind = isPlainBoard(board.value) ? 'plain' : 'terrain';
      checkUniquenessAndCoverage(board.value, kind, target, findings);
      if (kind !== 'plain') continue;
      recordSymmetryKey(puzzle.definition, target, seenKeys, findings);
      prev = checkPlainBoardQuality(puzzle, target, prev, findings);
    }
  }
  return findings;
}

function createNumberlinkPuzzleContent(): PuzzleContent {
  const memo = createNumberlinkMemo();
  return {
    rulesVersion: 1,
    quality: {
      rules: NUMBERLINK_QUALITY_RULES,
      assessCatalog: assessNumberlinkCatalog,
    },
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
    hint: (definition, state) => hint(memo, definition, state),
    validatePublication: (definition, evidence) =>
      validatePublication(memo, definition, evidence),
    statistics: (definition, state) => statistics(memo, definition, state),
  };
}

export const numberlinkPuzzleContent: PuzzleContent =
  createNumberlinkPuzzleContent();
