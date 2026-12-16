import type {
  BundledPuzzle,
  BundledPuzzlePack,
  PuzzleChange,
  PuzzleContent,
  PuzzleEvidence,
  PuzzleValidation,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { sokobanBoxobanPacks, sokobanWarehousePacks } from './sokoban-catalog';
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
    next.set(encodeSokobanPosition(position), move);
    const moved = applySokobanMove(located.board, position, direction.value);
    if (!moved.valid) break;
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

function allBundledSokobanPacks(): readonly BundledPuzzlePack[] {
  return [sokobanStarterPack, ...sokobanWarehousePacks, ...sokobanBoxobanPacks];
}

function addPackWitnesses(
  reader: Reader,
  map: Map<string, ReadonlyMap<string, string>>,
  pack: BundledPuzzlePack
): void {
  for (const puzzle of pack.puzzles) {
    if (!puzzle.witness?.length || map.has(puzzle.definition)) continue;
    const byPosition = buildPuzzleWitnessMap(
      reader,
      puzzle.definition,
      puzzle.witness
    );
    if (byPosition !== undefined) map.set(puzzle.definition, byPosition);
  }
}

function buildStarterWitnesses(
  reader: Reader
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const map = new Map<string, ReadonlyMap<string, string>>();
  for (const pack of allBundledSokobanPacks()) {
    addPackWitnesses(reader, map, pack);
  }
  return map;
}

type ParTarget = { readonly parMoves: number; readonly parPushes: number };

function replayWitnessPar(
  reader: Reader,
  puzzle: BundledPuzzle
): ParTarget | null {
  if (!puzzle.witness?.length) return null;
  const board = reader.board(puzzle.definition);
  if (!board.valid) return null;
  const start = initialSokobanPosition(board.value);
  if (!start.valid) return null;
  let current = start.value;
  for (const action of puzzle.witness) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) return null;
    const next = applySokobanMove(board.value, current, direction.value);
    if (!next.valid) return null;
    current = next.value;
  }
  return sokobanComplete(board.value, current)
    ? { parMoves: current.moves, parPushes: current.pushes }
    : null;
}

function buildBundledPuzzleIndex(): ReadonlyMap<string, BundledPuzzle> {
  const index = new Map<string, BundledPuzzle>();
  for (const pack of allBundledSokobanPacks()) {
    for (const puzzle of pack.puzzles) {
      if (puzzle.witness?.length && !index.has(puzzle.definition))
        index.set(puzzle.definition, puzzle);
    }
  }
  return index;
}

function createParLookup(reader: Reader) {
  let byDefinition: ReadonlyMap<string, BundledPuzzle> | undefined;
  const cached = new Map<string, ParTarget | null>();
  return (definition: string): ParTarget | null => {
    const hit = cached.get(definition);
    if (hit !== undefined) return hit;
    byDefinition ??= buildBundledPuzzleIndex();
    const puzzle = byDefinition.get(definition);
    const par = puzzle === undefined ? null : replayWitnessPar(reader, puzzle);
    cached.set(definition, par);
    return par;
  };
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
  state: string,
  getPar: (definition: string) => ParTarget | null
): ReturnType<NonNullable<PuzzleContent['statistics']>> {
  const read = reader.position(definition, state);
  if (!read.valid) return {};
  const par = getPar(definition);
  const base = {
    moves: read.value.position.moves,
    pushes: read.value.position.pushes,
  };
  return par === null ? base : { ...base, ...par };
}

function createSokobanPuzzleContent(): PuzzleContent {
  const reader = readersFor();
  let cachedWitnesses:
    | ReadonlyMap<string, ReadonlyMap<string, string>>
    | undefined;
  const starterWitnesses = () =>
    (cachedWitnesses ??= buildStarterWitnesses(reader));
  const getPar = createParLookup(reader);
  const memo: { line: HintLine | null } = { line: null };
  return {
    rulesVersion: 1,
    starterPacks: [sokobanStarterPack],
    history: 'snapshots',
    rules: rulesFor(reader),
    hint: (definition, state) =>
      hintOf({ reader, starterWitnesses, memo }, definition, state),
    validatePublication: (definition, evidence) =>
      validatePublication(reader, definition, evidence),
    statistics: (definition, state) =>
      statisticsOf(reader, definition, state, getPar),
  };
}

export const sokobanPuzzleContent: PuzzleContent = createSokobanPuzzleContent();
