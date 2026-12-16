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
  PuzzleValidation,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { analyzeSokobanSolution } from './boxoban-import';
import { validateSokobanDefinition } from './sokoban-definition';
import {
  applySokobanMove,
  decodeSokobanAction,
  decodeSokobanPosition,
  encodeSokobanPosition,
  initialSokobanPosition,
  sokobanComplete,
} from './sokoban-position';
import { solveSokobanByPushes } from './sokoban-push-solver';
import { sokobanSymmetryKey } from './sokoban-rows';
import { sokobanStarterPack } from './sokoban-starter-pack';
import type {
  SokobanBoard,
  SokobanPosition,
  Validation,
} from './sokoban-types';

type Located = {
  readonly board: SokobanBoard;
  readonly position: SokobanPosition;
};

type Reader = {
  readonly board: (definition: string) => Validation<SokobanBoard>;
  readonly position: (definition: string, state: string) => Validation<Located>;
};

function validation<T>(result: Validation<T>): PuzzleValidation {
  return result.valid ? { valid: true } : result;
}

function change(result: Validation<SokobanPosition>): PuzzleChange {
  return result.valid
    ? { accepted: true, state: encodeSokobanPosition(result.value) }
    : { accepted: false, issues: result.issues };
}

function readersFor(): Reader {
  let lastBoard:
    | { definition: string; checked: { valid: true; value: SokobanBoard } }
    | undefined;

  const board = (definition: string): Validation<SokobanBoard> => {
    if (lastBoard && lastBoard.definition === definition)
      return lastBoard.checked;
    const checked = validateSokobanDefinition(definition);
    if (checked.valid) lastBoard = { definition, checked };
    return checked;
  };

  const position = (definition: string, state: string): Validation<Located> => {
    const read = board(definition);
    if (!read.valid) return read;
    const decoded = decodeSokobanPosition(read.value, state);
    if (!decoded.valid) return decoded;
    return {
      valid: true,
      value: { board: read.value, position: decoded.value },
    };
  };

  return { board, position };
}

function apply(
  reader: Reader,
  definition: string,
  state: string,
  action: string
): PuzzleChange {
  const read = reader.position(definition, state);
  if (!read.valid) return { accepted: false, issues: read.issues };
  const direction = decodeSokobanAction(action);
  if (!direction.valid) return { accepted: false, issues: direction.issues };
  return change(
    applySokobanMove(read.value.board, read.value.position, direction.value)
  );
}

function complete(reader: Reader, definition: string, state: string): boolean {
  const read = reader.position(definition, state);
  return read.valid && sokobanComplete(read.value.board, read.value.position);
}

function rulesFor(reader: Reader): PuzzleContent['rules'] {
  return {
    validateDefinition: (definition) => validation(reader.board(definition)),
    initial: (definition) => {
      const board = reader.board(definition);
      return board.valid
        ? change(initialSokobanPosition(board.value))
        : { accepted: false, issues: board.issues };
    },
    validateState: (definition, state) =>
      validation(reader.position(definition, state)),
    apply: (definition, state, action) =>
      apply(reader, definition, state, action),
    complete: (definition, state) => complete(reader, definition, state),
  };
}

function validatePublication(
  reader: Reader,
  definition: string,
  evidence?: PuzzleEvidence
): PuzzleValidation {
  const board = reader.board(definition);
  if (!board.valid) return board;
  if (evidence !== undefined && complete(reader, definition, evidence.state))
    return { valid: true };
  return {
    valid: false,
    issues: [
      {
        code: 'needs_playtest',
        message: 'Complete a playtest of this board before publication.',
      },
    ],
  };
}

const HINT_MAX_EXPANSIONS = 50_000;

function hintOf(
  reader: Reader,
  definition: string,
  state: string
): string | null {
  const read = reader.position(definition, state);
  if (!read.valid) return null;
  const { board, position } = read.value;
  const solved = solveSokobanByPushes(
    { ...board, worker: position.worker, crates: position.crates },
    { maxExpansions: HINT_MAX_EXPANSIONS }
  );
  if (solved.status !== 'solved') return null;
  const first = solved.moves.charAt(0);
  return first === '' ? null : first;
}

function statisticsOf(
  reader: Reader,
  definition: string,
  state: string
): ReturnType<NonNullable<PuzzleContent['statistics']>> {
  const read = reader.position(definition, state);
  return read.valid
    ? { moves: read.value.position.moves, pushes: read.value.position.pushes }
    : {};
}

const SOKOBAN_QUALITY_RULES: readonly PuzzleQualityRule[] = [
  {
    id: 'SK-ALL-CRATES-MOVED',
    pillar: 'minimality',
    scope: 'game',
    title: 'Every crate participates in the solution',
    requirement:
      'Every crate on the board must move during the solved witness.',
    remedy: 'Remove idle decoy crates or revise the puzzle solution.',
  },
  {
    id: 'SK-NO-DEAD-ALCOVES',
    pillar: 'minimality',
    scope: 'game',
    title: 'No unvisited dead-end alcoves',
    requirement:
      'Reachable unvisited floor tiles must not form dead-end alcoves.',
    remedy: 'Wall off unused dead-end alcoves cleanly.',
  },
  {
    id: 'SK-NO-OPEN-2X2',
    pillar: 'minimality',
    scope: 'game',
    title: 'No unvisited open 2x2 rooms',
    requirement:
      'Reachable unvisited floor tiles must not contain open 2x2 blocks.',
    remedy: 'Fill one corner of unvisited 2x2 rooms and re-prune alcoves.',
  },
  {
    id: 'SK-TIGHT-FLOOR',
    pillar: 'minimality',
    scope: 'game',
    title: 'Tight floor efficiency ratio',
    requirement:
      'Unused reachable floor ratio stays <= 0.10 (<= 0.18 in starter basics).',
    remedy: 'Tighten excess floor space around the solution corridor.',
  },
  {
    id: 'SK-SYMMETRY-UNIQUE',
    pillar: 'minimality',
    scope: 'game',
    title: 'No dihedral duplicate rooms',
    requirement: 'Bundled boards must be unique under 8-way dihedral symmetry.',
    remedy: 'Exclude mirror or rotated duplicates from bundled packs.',
  },
  {
    id: 'SK-PUSH-PROGRESSION',
    pillar: 'progression',
    scope: 'game',
    title: 'Monotonic within-pack push count',
    requirement:
      'Non-starter packs order puzzles by non-decreasing push count.',
    remedy: 'Sort pack puzzles monotonically by optimal push count.',
  },
];

function addSkFinding(
  findings: PuzzleQualityFinding[],
  rule: string,
  target: string,
  message: string
): void {
  const match = SOKOBAN_QUALITY_RULES.find((item) => item.id === rule);
  findings.push({
    rule,
    target,
    message,
    remedy: match?.remedy ?? 'Fix the Sokoban quality issue.',
  });
}

type SokobanCheckLimits = {
  readonly packId: string;
  readonly maxUnusedRatio: number;
};

function recordSokobanMetrics(
  board: SokobanBoard,
  puzzle: QualityPackEntry,
  limits: SokobanCheckLimits,
  findings: PuzzleQualityFinding[]
): number | null {
  const target = `${limits.packId}/${puzzle.id}`;
  const info = analyzeSokobanSolution(board, puzzle.witness.join(''));
  if (!info.valid) return null;
  if (!info.allCratesMoved) {
    addSkFinding(
      findings,
      'SK-ALL-CRATES-MOVED',
      target,
      'One or more crates never move in witness'
    );
  }
  if (info.unvisitedDeadAlcoves > 0) {
    addSkFinding(
      findings,
      'SK-NO-DEAD-ALCOVES',
      target,
      `Found ${info.unvisitedDeadAlcoves} unvisited dead alcove(s)`
    );
  }
  if (info.unvisitedOpen2x2 > 0) {
    addSkFinding(
      findings,
      'SK-NO-OPEN-2X2',
      target,
      `Found ${info.unvisitedOpen2x2} unvisited open 2x2 region(s)`
    );
  }
  if (info.unusedRatio > limits.maxUnusedRatio) {
    addSkFinding(
      findings,
      'SK-TIGHT-FLOOR',
      target,
      `unusedRatio ${info.unusedRatio.toFixed(3)} exceeds ${limits.maxUnusedRatio}`
    );
  }
  return info.pushes;
}

function recordSokobanSymmetry(
  board: SokobanBoard,
  target: string,
  seenKeys: Map<string, string>,
  findings: PuzzleQualityFinding[]
): void {
  const key = sokobanSymmetryKey(board);
  const prevId = seenKeys.get(key);
  if (prevId !== undefined) {
    addSkFinding(
      findings,
      'SK-SYMMETRY-UNIQUE',
      target,
      `Duplicate of ${prevId}`
    );
    return;
  }
  seenKeys.set(key, target);
}

function assessSokobanPack(
  pack: QualityPack,
  seenKeys: Map<string, string>,
  findings: PuzzleQualityFinding[]
): void {
  const mode = pack.id === sokobanStarterPack.id ? 'starter' : 'catalog';
  const limits: SokobanCheckLimits = {
    packId: pack.id,
    maxUnusedRatio: mode === 'starter' ? 0.18 : 0.1,
  };
  let prevPushes = 0;
  for (const puzzle of pack.puzzles) {
    const board = validateSokobanDefinition(puzzle.definition);
    if (!board.valid) continue;
    recordSokobanSymmetry(
      board.value,
      `${pack.id}/${puzzle.id}`,
      seenKeys,
      findings
    );
    const pushes = recordSokobanMetrics(board.value, puzzle, limits, findings);
    if (pushes === null) continue;
    if (mode === 'catalog' && pushes < prevPushes) {
      addSkFinding(
        findings,
        'SK-PUSH-PROGRESSION',
        `${pack.id}/${puzzle.id}`,
        `Push count ${pushes} regressed below ${prevPushes}`
      );
    }
    prevPushes = pushes;
  }
}

function assessSokobanCatalog(
  packs: readonly QualityPack[]
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  const seenKeys = new Map<string, string>();
  for (const pack of packs) assessSokobanPack(pack, seenKeys, findings);
  return findings;
}

function createSokobanPuzzleContent(): PuzzleContent {
  const reader = readersFor();
  return {
    rulesVersion: 1,
    quality: {
      rules: SOKOBAN_QUALITY_RULES,
      assessCatalog: assessSokobanCatalog,
    },
    starterPacks: [sokobanStarterPack],
    history: 'snapshots',
    rules: rulesFor(reader),
    hint: (definition, state) => hintOf(reader, definition, state),
    validatePublication: (definition, evidence) =>
      validatePublication(reader, definition, evidence),
    statistics: (definition, state) => statisticsOf(reader, definition, state),
  };
}

export const sokobanPuzzleContent: PuzzleContent = createSokobanPuzzleContent();
