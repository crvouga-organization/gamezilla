import type {
  PuzzleChange,
  PuzzleContent,
  PuzzleEvidence,
  PuzzleValidation,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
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

function positionKey(
  position: Pick<SokobanPosition, 'worker' | 'crates'>
): string {
  const crates = [...position.crates]
    .map((crate) => `${crate.x},${crate.y}`)
    .sort()
    .join(';');
  return `${position.worker.x},${position.worker.y}|${crates}`;
}

let starterWitnesses: Map<string, ReadonlyMap<string, string>> | undefined;

function starterWitnessFor(
  reader: Reader,
  definition: string
): ReadonlyMap<string, string> | undefined {
  if (starterWitnesses === undefined) {
    starterWitnesses = new Map();
    for (const puzzle of sokobanStarterPack.puzzles) {
      const board = reader.board(puzzle.definition);
      if (!board.valid || !puzzle.witness?.length) continue;
      const start = initialSokobanPosition(board.value);
      if (!start.valid) continue;
      const byPosition = new Map<string, string>();
      let current = start.value;
      for (const action of puzzle.witness) {
        const direction = decodeSokobanAction(action);
        if (!direction.valid) break;
        const key = positionKey(current);
        if (!byPosition.has(key)) byPosition.set(key, action);
        const next = applySokobanMove(board.value, current, direction.value);
        if (!next.valid) break;
        current = next.value;
      }
      if (byPosition.size > 0)
        starterWitnesses.set(puzzle.definition, byPosition);
    }
  }
  return starterWitnesses.get(definition);
}

function hintOf(
  reader: Reader,
  definition: string,
  state: string
): string | null {
  const read = reader.position(definition, state);
  if (!read.valid) return null;
  const { board, position } = read.value;
  const witness = starterWitnessFor(reader, definition)?.get(
    positionKey(position)
  );
  if (witness !== undefined) return witness;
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

function createSokobanPuzzleContent(): PuzzleContent {
  const reader = readersFor();
  return {
    rulesVersion: 1,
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
