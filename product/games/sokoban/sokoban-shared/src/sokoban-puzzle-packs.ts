import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type {
  PuzzleChange,
  PuzzleEvidence,
  PuzzleMoveTarget,
  PuzzlePacks,
  PuzzleValidation,
} from '@platform/turn-game-shared/game-puzzle-packs';
import {
  analyzeSokobanDeadlock,
  type SokobanDeadlockReport,
} from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import {
  sokobanCorrections,
  validateSokobanDefinition,
} from './sokoban-definition';
import { squareName, stepCell } from './sokoban-notation';
import {
  applySokobanMove,
  decodeSokobanAction,
  decodeSokobanPosition,
  encodeSokobanPosition,
  initialSokobanPosition,
  SOKOBAN_MOVE_LIMIT,
  sokobanComplete,
} from './sokoban-position';
import { solveSokobanByPushes } from './sokoban-push-solver';
import {
  shippedSokobanParMoves,
  solveSokoban,
  solveSokobanOptimalMoveSummary,
  solveSokobanOptimalMoves,
} from './sokoban-solver';
import { sokobanDaily, sokobanStarterPack } from './sokoban-starter-pack';
import {
  type Cell,
  type SokobanBoard,
  type SokobanDirection,
  type SokobanIssue,
  type SokobanPosition,
  squareAt,
  type Validation,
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
  let lastPosition:
    | {
        definition: string;
        state: string;
        located: { valid: true; value: Located };
      }
    | undefined;

  const board = (definition: string): Validation<SokobanBoard> => {
    if (lastBoard && lastBoard.definition === definition)
      return lastBoard.checked;
    const checked = validateSokobanDefinition(definition);
    if (checked.valid) lastBoard = { definition, checked };
    return checked;
  };

  const position = (definition: string, state: string): Validation<Located> => {
    if (
      lastPosition &&
      lastPosition.definition === definition &&
      lastPosition.state === state
    )
      return lastPosition.located;
    const read = board(definition);
    if (!read.valid) return read;
    const decoded = decodeSokobanPosition(read.value, state);
    if (!decoded.valid) return decoded;
    const located: { valid: true; value: Located } = {
      valid: true,
      value: { board: read.value, position: decoded.value },
    };
    lastPosition = { definition, state, located };
    return located;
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

function rulesFor(reader: Reader): PuzzlePacks['rules'] {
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
const HINT_WEIGHT = 5;

type HintLine = {
  readonly definition: string;
  readonly next: ReadonlyMap<string, string>;
};

function lineOf(located: Located, moves: string): Map<string, string> {
  const next = new Map<string, string>();
  let position = located.position;
  for (const move of moves) {
    const direction = decodeSokobanAction(move);
    if (!direction.valid) break;
    const moved = applySokobanMove(located.board, position, direction.value);
    if (!moved.valid) break;
    next.set(encodeSokobanPosition(position), move);
    position = moved.value;
  }
  return next;
}

function positionKey(
  position: Pick<SokobanPosition, 'worker' | 'crates'>
): string {
  const crates = [...position.crates]
    .map((crate) => `${crate.x},${crate.y}`)
    .sort()
    .join(';');
  return `${position.worker.x},${position.worker.y}|${crates}`;
}

function buildPuzzleWitnessMap(
  reader: Reader,
  definition: string,
  witness: readonly string[]
): ReadonlyMap<string, string> | undefined {
  const board = reader.board(definition);
  if (!board.valid || !witness.length) return undefined;
  const start = initialSokobanPosition(board.value);
  if (!start.valid) return undefined;
  const byPosition = new Map<string, string>();
  let current = start.value;
  for (const action of witness) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) break;
    const key = positionKey(current);
    if (!byPosition.has(key)) byPosition.set(key, action);
    const next = applySokobanMove(board.value, current, direction.value);
    if (!next.valid) break;
    current = next.value;
  }
  return byPosition.size > 0 ? byPosition : undefined;
}

function buildStarterWitnesses(
  reader: Reader
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const map = new Map<string, ReadonlyMap<string, string>>();
  for (const puzzle of sokobanStarterPack.puzzles) {
    if (!puzzle.witness?.length) continue;
    const byPosition = buildPuzzleWitnessMap(
      reader,
      puzzle.definition,
      puzzle.witness
    );
    if (byPosition !== undefined) map.set(puzzle.definition, byPosition);
  }
  return map;
}

type HintContext = {
  readonly reader: Reader;
  readonly starterWitnesses: () => ReadonlyMap<
    string,
    ReadonlyMap<string, string>
  >;
  readonly memo: { line: HintLine | null };
};

function hintOf(
  context: HintContext,
  definition: string,
  state: string
): string | null {
  const { reader, starterWitnesses, memo } = context;
  const known =
    memo.line?.definition === definition
      ? memo.line.next.get(state)
      : undefined;
  if (known !== undefined) return known;
  const read = reader.position(definition, state);
  if (!read.valid) return null;
  const { board, position } = read.value;
  if (position.moves >= SOKOBAN_MOVE_LIMIT || sokobanComplete(board, position))
    return null;
  const witness = starterWitnesses()
    .get(definition)
    ?.get(positionKey(position));
  if (witness !== undefined) return witness;
  const solved = solveSokobanByPushes(
    { ...board, worker: position.worker, crates: position.crates },
    { maxExpansions: HINT_MAX_EXPANSIONS, weight: HINT_WEIGHT }
  );
  if (solved.status !== 'solved') return null;
  memo.line = { definition, next: lineOf(read.value, solved.moves) };
  const first = solved.moves.charAt(0);
  return first === '' ? null : first;
}

function statisticsOf(
  reader: Reader,
  definition: string,
  state: string
): ReturnType<NonNullable<PuzzlePacks['statistics']>> {
  const read = reader.position(definition, state);
  return read.valid
    ? { moves: read.value.position.moves, pushes: read.value.position.pushes }
    : {};
}

const PAR_MAX_EXPANSIONS = 5_000;
const PAR_MAX_CRATES = 8;
const PAR_CACHE_LIMIT = 64;

function optimalMovesOf(
  cache: Map<string, number | null>,
  definition: string,
  board: SokobanBoard
): number | null {
  const shipped = shippedSokobanParMoves(definition);
  if (shipped !== null) return shipped;
  if (cache.has(definition)) return cache.get(definition) ?? null;
  const solved =
    board.crates.length > PAR_MAX_CRATES
      ? null
      : solveSokobanOptimalMoves(board, { maxExpansions: PAR_MAX_EXPANSIONS });
  if (cache.size >= PAR_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(definition, solved);
  return solved;
}

function moveTargetOf(
  reader: Reader,
  parCache: Map<string, number | null>,
  definition: string,
  state: string
): PuzzleMoveTarget | null {
  const read = reader.position(definition, state);
  if (!read.valid) return null;
  const optimalMoves = optimalMovesOf(parCache, definition, read.value.board);
  return optimalMoves === null
    ? null
    : { moves: read.value.position.moves, optimalMoves };
}

function createSokobanPuzzlePacks(reader: Reader): PuzzlePacks {
  let cachedWitnesses:
    | ReadonlyMap<string, ReadonlyMap<string, string>>
    | undefined;
  const starterWitnesses = () =>
    (cachedWitnesses ??= buildStarterWitnesses(reader));
  const memo: { line: HintLine | null } = { line: null };
  const parCache = new Map<string, number | null>();
  return {
    rulesVersion: 1,
    daily: sokobanDaily,
    starterPacks: [sokobanStarterPack],
    history: 'snapshots',
    rules: rulesFor(reader),
    hint: (definition, state) =>
      hintOf({ reader, starterWitnesses, memo }, definition, state),
    validatePublication: (definition, evidence) =>
      validatePublication(reader, definition, evidence),
    statistics: (definition, state) => statisticsOf(reader, definition, state),
    moveTarget: (definition, state) =>
      moveTargetOf(reader, parCache, definition, state),
  };
}

const replayReader = readersFor();
export const sokobanPuzzlePacks = createSokobanPuzzlePacks(replayReader);

export type SokobanBoardSolvability =
  | {
      readonly status: 'incomplete';
      readonly issues: readonly SokobanIssue[];
    }
  | {
      readonly status: 'solvable';
      readonly optimalMoves: number | null;
      readonly moves: number;
      readonly pushes: number;
    }
  | {
      readonly status: 'unsolvable';
      readonly deadlock: SokobanDeadlockReport | null;
    }
  | { readonly status: 'inconclusive' };

function countSolutionPushes(
  board: SokobanBoard,
  start: SokobanPosition,
  actions: readonly string[]
): number {
  let position = start;
  for (const action of actions) {
    const direction = decodeSokobanAction(action);
    assert.ok(direction.valid, 'BFS solution action must decode');
    const next = applySokobanMove(board, position, direction.value);
    assert.ok(next.valid, 'BFS solution action must apply');
    position = next.value;
  }
  return position.pushes;
}

function solveEditorFallback(
  board: SokobanBoard,
  start: SokobanPosition,
  maxExpansions: number
): SokobanBoardSolvability {
  const bfsCheck = solveSokoban(board, {
    maxStates: Math.min(maxExpansions, 1_200),
  });
  if (bfsCheck.status === 'solved') {
    return {
      status: 'solvable',
      optimalMoves: bfsCheck.actions.length,
      moves: bfsCheck.actions.length,
      pushes: countSolutionPushes(board, start, bfsCheck.actions),
    };
  }
  return bfsCheck.status === 'unsolvable'
    ? { status: 'unsolvable', deadlock: null }
    : { status: 'inconclusive' };
}

function solvableBoardResult(
  board: SokobanBoard,
  pushSolved: { readonly moves: string; readonly pushes: number }
): SokobanBoardSolvability {
  const optimal =
    board.crates.length <= 6
      ? solveSokobanOptimalMoveSummary(board, { maxExpansions: 2_500 })
      : null;
  if (optimal !== null) {
    return {
      status: 'solvable',
      optimalMoves: optimal.moves,
      moves: optimal.moves,
      pushes: optimal.pushes,
    };
  }
  return {
    status: 'solvable',
    optimalMoves: null,
    moves: pushSolved.moves.length,
    pushes: pushSolved.pushes,
  };
}

export function checkSokobanBoardSolvability(
  board: SokobanBoard,
  options?: { readonly maxExpansions?: number }
): SokobanBoardSolvability {
  const issues = sokobanCorrections(board);
  if (issues.length > 0 || board.worker === null)
    return { status: 'incomplete', issues };

  const start = initialSokobanPosition(board);
  if (!start.valid) return { status: 'incomplete', issues: start.issues };
  if (sokobanComplete(board, start.value))
    return { status: 'solvable', optimalMoves: 0, moves: 0, pushes: 0 };

  const deadlock = analyzeSokobanDeadlock(board, start.value);
  if (deadlock.deadlocked) return { status: 'unsolvable', deadlock };

  const maxExpansions = options?.maxExpansions ?? 4_000;
  const pushSolved = solveSokobanByPushes(board, {
    maxExpansions,
    weight: 3,
  });
  return pushSolved.status === 'solved'
    ? solvableBoardResult(board, pushSolved)
    : solveEditorFallback(board, start.value, maxExpansions);
}

function pushDetail(
  board: SokobanBoard,
  from: Cell,
  direction: SokobanDirection
) {
  const to = stepCell(from, direction);
  return {
    from: squareName(from),
    to: squareName(to),
    leftGoal: squareAt(board, from) === 'goal',
    reachedGoal: squareAt(board, to) === 'goal',
  };
}

export function sokobanReplay(
  definition: string,
  state: string,
  actions: readonly string[] | undefined
) {
  if (!actions?.length) return null;
  const saved = replayReader.position(definition, state);
  if (!saved.valid) return null;
  const { board, position } = saved.value;
  if (position.moves !== actions.length || !sokobanComplete(board, position))
    return null;
  return replayMoves(board, position, actions);
}

function replayMoves(
  board: SokobanBoard,
  saved: SokobanPosition,
  actions: readonly string[]
) {
  const start = initialSokobanPosition(board);
  if (!start.valid) return null;
  let position = start.value;
  const positions = [position];
  const directions: SokobanDirection[] = [];
  const pushes: { move: number; detail: ReturnType<typeof pushDetail> }[] = [];
  for (const action of actions) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) return null;
    const next = applySokobanMove(board, position, direction.value);
    if (!next.valid) return null;
    directions.push(direction.value);
    if (next.value.pushes > position.pushes) {
      pushes.push({
        move: next.value.moves,
        detail: pushDetail(board, next.value.worker, direction.value),
      });
    }
    position = next.value;
    positions.push(position);
  }
  if (encodeSokobanPosition(position) !== encodeSokobanPosition(saved))
    return null;
  return {
    moves: position.moves,
    pushes: position.pushes,
    directions: Object.freeze(directions),
    frame(step: number) {
      const current = present(positions[step], 'saved Sokoban move');
      const latest = pushes[current.pushes - 1];
      const push = latest?.move === step ? latest.detail : undefined;
      return {
        board: { ...board, worker: current.worker, crates: current.crates },
        moves: current.moves,
        pushes: current.pushes,
        push,
        previousPush: push ? pushes[current.pushes - 2]?.move : latest?.move,
        nextPush: pushes[current.pushes]?.move,
      };
    },
  };
}
