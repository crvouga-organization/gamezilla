import { present } from '@platform/assert-shared/present';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import type {
  PuzzleChange,
  PuzzlePacks,
  replayPuzzleEvidence,
} from '@platform/turn-game-shared/game-puzzle-packs';
import type { advanceAttemptHistory } from '@product/game-puzzle-shared/attempt-history';
import {
  attemptHistoryStates,
  currentAttemptState,
} from '@product/game-puzzle-shared/attempt-history';
import type {
  AttemptCommand,
  AttemptHistory,
  decodeAttemptHistory,
} from '@product/game-puzzle-shared/attempt-types';
import type {
  Puzzle,
  PuzzleGuide,
  Refused,
  Ruled,
  Umpire,
} from '@product/puzzle-models-harness/umpire';
import type { Doubt } from './doubts';

export type AttemptDesk = {
  readonly advance: typeof advanceAttemptHistory;
  readonly reopen: typeof decodeAttemptHistory;
  readonly replay: typeof replayPuzzleEvidence;
};

export type PuzzleGame = {
  readonly id: string;
  readonly content: PuzzlePacks;
  readonly puzzles: readonly Puzzle[];
  readonly guide: PuzzleGuide;
  readonly desk: AttemptDesk;
};

export type AttemptAspect =
  | 'positions'
  | 'choices'
  | 'refusals'
  | 'reopening'
  | 'incomplete'
  | 'replay'
  | 'validity'
  | 'solution'
  | 'hints'
  | 'counting'
  | 'rules'
  | 'completion';

type Kept = {
  readonly action: string;
  readonly state: string;
  readonly ruled: Ruled | null;
};

export type Attempt = {
  readonly game: PuzzleGame;
  readonly puzzle: Puzzle;
  readonly doubts: Doubt<AttemptAspect>[];
  umpire: Umpire | null;
  history: AttemptHistory;
  kept: readonly Kept[];
  cursor: number;
  hints: number;
  readonly interrupted: {
    readonly saved: string;
    readonly kept: readonly Kept[];
    readonly cursor: number;
    readonly hints: number;
  }[];
  note: string;
};

type Wanted =
  | { readonly refusal: string }
  | { readonly kept: readonly Kept[]; readonly cursor: number };

const NOTHING_EARLIER = 'PUZZLE_NO_EARLIER_POSITION';
const NOTHING_LATER = 'PUZZLE_NO_REDO';
const NOT_ALLOWED = 'PUZZLE_ACTION_INVALID';
const MOST_HINTS = 2_000;

export function openPuzzle(game: PuzzleGame, puzzle: Puzzle) {
  const initial = game.content.rules.initial(puzzle.definition);
  if (!initial.accepted)
    throw new Error(
      `${puzzle.id} cannot be opened: ${initial.issues.map(({ code }) => code).join(', ')}`
    );
  const umpire = game.guide.referee?.open(puzzle.definition) ?? null;
  const ruled = umpire === null ? null : umpire.first;
  return {
    umpire,
    history: { entries: [{ action: null, state: initial.state }], cursor: 0 },
    kept: [{ action: '', state: initial.state, ruled }],
    cursor: 0,
    hints: 0,
  };
}

export function here({ kept, cursor }: Attempt): Kept {
  return present(kept[cursor], 'the kept position of the attempt');
}

function doubt(
  attempt: Attempt,
  about: AttemptAspect,
  claim: string,
  evidence: string
): void {
  const { puzzle, kept, cursor } = attempt;
  const actions = kept.slice(1, cursor + 1).map(({ action }) => action);
  attempt.doubts.push({
    about,
    claim,
    evidence: `${evidence}; puzzle ${puzzle.id} ${puzzle.definition}; after ${actions.join(' ') || 'no action'}`,
  });
}

export function isSolved(attempt: Attempt): boolean {
  const { game, puzzle } = attempt;
  return game.content.rules.complete(puzzle.definition, here(attempt).state);
}

export function isOnTheLine({ puzzle, kept, cursor }: Attempt): boolean {
  return (
    puzzle.witness.length > 0 &&
    cursor <= puzzle.witness.length &&
    kept
      .slice(1, cursor + 1)
      .every(({ action }, at) => action === puzzle.witness[at])
  );
}

function answered(
  { game, puzzle, history }: Attempt,
  command: AttemptCommand
): AttemptHistory | string {
  try {
    return game.desk.advance({
      game: game.content,
      definition: puzzle.definition,
      history,
      command,
    });
  } catch (error) {
    if (error instanceof MutationError) return error.code;
    throw error;
  }
}

function refuse(
  attempt: Attempt,
  command: AttemptCommand,
  refusal: string
): void {
  const before = JSON.stringify(attempt.history);
  const answer = answered(attempt, command);
  if (typeof answer !== 'string')
    doubt(
      attempt,
      'refusals',
      'a command that has to be refused was accepted',
      JSON.stringify(command)
    );
  else if (answer !== refusal)
    doubt(
      attempt,
      'refusals',
      'a refusal gives the wrong reason',
      `${JSON.stringify(command)} gave ${answer} instead of ${refusal}`
    );
  else if (JSON.stringify(attempt.history) !== before)
    doubt(
      attempt,
      'refusals',
      'a refused command changed the attempt',
      JSON.stringify(command)
    );
}

function comparePosition(attempt: Attempt, kind: AttemptCommand['kind']): void {
  const { history, kept, cursor } = attempt;
  const shown = currentAttemptState(history);
  if (shown !== here(attempt).state)
    doubt(
      attempt,
      'positions',
      kind === 'play'
        ? 'an accepted action does not lead to its position'
        : `${kind} does not return to the kept position`,
      `shown ${shown}, kept ${here(attempt).state}`
    );
  if (history.cursor !== cursor || history.entries.length !== kept.length)
    doubt(
      attempt,
      'choices',
      'the choices to undo and redo are wrong',
      `${String(history.cursor)} of ${String(history.entries.length)} instead of ${String(cursor)} of ${String(kept.length)}`
    );
  compareHints(attempt);
}

function compareHints(attempt: Attempt): void {
  const { history, hints } = attempt;
  if ((history.hintsUsed ?? 0) !== hints)
    doubt(
      attempt,
      'counting',
      'the number of hints used is wrong',
      `${String(history.hintsUsed)} instead of ${String(hints)}`
    );
}

function send(attempt: Attempt, command: AttemptCommand, wanted: Wanted): void {
  if ('refusal' in wanted) {
    refuse(attempt, command, wanted.refusal);
    return;
  }
  const answer = answered(attempt, command);
  if (typeof answer === 'string') {
    doubt(
      attempt,
      'positions',
      'a command that has to be accepted was refused',
      `${JSON.stringify(command)} gave ${answer}`
    );
    return;
  }
  attempt.history = answer;
  attempt.kept = wanted.kept;
  attempt.cursor = wanted.cursor;
  comparePosition(attempt, command.kind);
}

export function undo(attempt: Attempt): void {
  const { kept, cursor } = attempt;
  send(
    attempt,
    { kind: 'undo' },
    cursor === 0 ? { refusal: NOTHING_EARLIER } : { kept, cursor: cursor - 1 }
  );
}

export function redo(attempt: Attempt): void {
  const { kept, cursor } = attempt;
  send(
    attempt,
    { kind: 'redo' },
    cursor === kept.length - 1
      ? { refusal: NOTHING_LATER }
      : { kept, cursor: cursor + 1 }
  );
}

function compareRuling(
  attempt: Attempt,
  action: string,
  change: PuzzleChange,
  ruling: Ruled | Refused
): void {
  const { referee } = attempt.game.guide;
  if ('refused' in ruling) {
    if (change.accepted)
      doubt(
        attempt,
        'rules',
        'an action the rules forbid is accepted',
        `${action} breaks ${ruling.refused.join(', ')}`
      );
    else if (!ruling.refused.includes(change.issues[0]?.code ?? ''))
      doubt(
        attempt,
        'rules',
        'a refused action is told the wrong reason',
        `${action} gave ${change.issues[0]?.code ?? 'no reason'} instead of ${ruling.refused.join(', ')}`
      );
    return;
  }
  if (!change.accepted) {
    doubt(
      attempt,
      'rules',
      'an action the rules allow is refused',
      `${action} gave ${change.issues.map(({ code }) => code).join(', ')}`
    );
    return;
  }
  const shown = referee?.shown(change.state) ?? ruling.board;
  if (shown !== ruling.board)
    doubt(
      attempt,
      'rules',
      'an action does not lead to the position the rules give',
      `${action} gave ${shown} instead of ${ruling.board}`
    );
}

function inspect(attempt: Attempt): void {
  const { game, puzzle, cursor } = attempt;
  const { rules, moveTarget } = game.content;
  const { state, ruled } = here(attempt);
  if (!rules.validateState(puzzle.definition, state).valid)
    doubt(attempt, 'validity', 'a position reached by play is invalid', state);
  const solved = isSolved(attempt);
  if (ruled !== null && ruled.solved !== solved)
    doubt(
      attempt,
      'completion',
      solved
        ? 'an unfinished puzzle counts as complete'
        : 'a finished puzzle does not count as complete',
      ruled.board
    );
  const target = moveTarget?.(puzzle.definition, state) ?? null;
  if (target === null) return;
  if (target.moves !== cursor)
    doubt(
      attempt,
      'counting',
      'the number of moves is not the number of actions taken',
      `${String(target.moves)} instead of ${String(cursor)}`
    );
  if (solved && cursor < target.optimalMoves)
    doubt(
      attempt,
      'counting',
      'a puzzle was solved in fewer moves than the best possible number',
      `${String(cursor)} instead of ${String(target.optimalMoves)}`
    );
}

export function play(attempt: Attempt, action: string, hint = false): boolean {
  const { game, puzzle, kept, cursor } = attempt;
  const { state } = here(attempt);
  const change = game.content.rules.apply(puzzle.definition, state, action);
  const ruling = attempt.umpire?.play(cursor, action) ?? null;
  if (ruling !== null) compareRuling(attempt, action, change, ruling);
  if (attempt.doubts.length > 0) return false;
  if (!change.accepted) {
    send(attempt, { kind: 'play', action }, { refusal: NOT_ALLOWED });
    return false;
  }
  const next: Kept = {
    action,
    state: change.state,
    ruled: ruling === null || 'refused' in ruling ? null : ruling,
  };
  if (hint) attempt.hints += 1;
  send(
    attempt,
    { kind: 'play', action, ...(hint ? { hint } : {}) },
    { kept: [...kept.slice(0, cursor + 1), next], cursor: cursor + 1 }
  );
  if (attempt.doubts.length === 0) inspect(attempt);
  return attempt.doubts.length === 0;
}

export function followSolution(attempt: Attempt, count: number): void {
  const { witness } = attempt.puzzle;
  for (let taken = 0; taken < count; taken += 1) {
    const action = witness[attempt.cursor];
    if (action === undefined) break;
    if (!play(attempt, action)) {
      if (attempt.doubts.length === 0)
        doubt(
          attempt,
          'solution',
          'an action of the known solution is refused',
          action
        );
      return;
    }
  }
  if (attempt.cursor === witness.length && !isSolved(attempt))
    doubt(
      attempt,
      'solution',
      'the known solution does not complete the puzzle',
      here(attempt).state
    );
}

export function followHints(attempt: Attempt): void {
  const { game, puzzle, doubts } = attempt;
  for (let given = 0; given < MOST_HINTS && !isSolved(attempt); given += 1) {
    const { state } = here(attempt);
    const hint = game.content.hint?.(puzzle.definition, state) ?? null;
    if (hint === null) {
      doubt(
        attempt,
        'hints',
        'a puzzle that can be solved gives no hint',
        state
      );
      return;
    }
    if (play(attempt, hint, true)) continue;
    if (doubts.length === 0)
      doubt(attempt, 'hints', 'a hint cannot be played', hint);
    return;
  }
  if (!isSolved(attempt))
    doubt(
      attempt,
      'hints',
      'following the hints never solves the puzzle',
      `${String(MOST_HINTS)} hints`
    );
}

export function reopen(attempt: Attempt): void {
  const { game, puzzle, kept, cursor } = attempt;
  const { definition } = puzzle;
  const saved = JSON.stringify(attempt.history);
  const history = game.desk.reopen(saved);
  if (history === null) {
    doubt(
      attempt,
      'reopening',
      'a saved attempt cannot be opened again',
      saved
    );
    return;
  }
  attempt.history = history;
  const states = attemptHistoryStates({
    game: game.content,
    definition,
    history,
  });
  const wrong = kept.findIndex(({ state }, at) => states?.[at] !== state);
  if (wrong !== -1 || states?.length !== kept.length)
    doubt(
      attempt,
      'reopening',
      'a saved attempt has other positions when it is opened again',
      `position ${String(wrong)} of ${String(kept.length)}`
    );
  if (
    history.cursor !== cursor ||
    currentAttemptState(history) !== here(attempt).state
  )
    doubt(
      attempt,
      'reopening',
      'a saved attempt opens at another position',
      `position ${String(history.cursor)} instead of ${String(cursor)}`
    );
  compareHints(attempt);
  const actions = kept.slice(1, cursor + 1).map(({ action }) => action);
  const replay = game.desk.replay(game.content.rules, definition, actions);
  if (!replay.valid || replay.evidence.state !== here(attempt).state)
    doubt(
      attempt,
      'replay',
      'the same actions lead to another position',
      replay.valid ? replay.evidence.state : 'the actions are refused'
    );
}
