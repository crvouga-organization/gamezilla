import type { DialogueQuery } from '@pkgs/dialogue-root-shared-ts/response-rules';

/**
 * When the coach speaks during puzzles and lessons.
 *
 * Thinking is the point of a puzzle, so the coach never speaks because time
 * passed. It stays out of the way of a puzzle the player is handling: an
 * easy puzzle, a first miss on an easy puzzle, a correct step. It speaks up
 * when its words help: a hard puzzle's opening idea, a second miss (struggle
 * deserves acknowledgement, not a lecture), a third miss (offer the hint and
 * point at it), a hint the player asked for, and a solve that cost effort.
 */
export type PracticeEvent =
  | { readonly kind: 'started' }
  /** A correct move; only a step of a forced line (`line`) earns a word. */
  | { readonly kind: 'step'; readonly line?: boolean | undefined }
  | { readonly kind: 'wrong'; readonly topic?: string | undefined }
  | { readonly kind: 'retry' }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'hint'; readonly solution: boolean }
  | { readonly kind: 'revealed' }
  | {
      readonly kind: 'solved';
      readonly packComplete?: boolean | undefined;
      readonly multipleMoves?: boolean | undefined;
    };

export type PracticeEffort = {
  readonly game: string;
  /** A puzzle the player is expected to see at a glance. */
  readonly easy: boolean;
  /** Wrong attempts on this puzzle so far, including this one. */
  readonly misses: number;
  /** The player has already asked for help on this puzzle. */
  readonly hinted: boolean;
};

/** Misses before the coach acknowledges the struggle. */
export const STRUGGLE_MISSES = 2;
/** Misses before the coach offers the hint. */
export const STUCK_MISSES = 3;

export type PracticeVoice = {
  readonly query: DialogueQuery;
  /** Point at the hint control while the line plays. */
  readonly pointAtHint?: boolean;
};

const QUIET: PracticeVoice = { query: { concept: 'observing' } };

function setback(effort: PracticeEffort, topic: string | undefined) {
  const { game, misses, hinted, easy } = effort;
  if (misses === STUCK_MISSES && !hinted)
    return { query: { concept: 'puzzleStuck', game }, pointAtHint: true };
  if (misses === STRUGGLE_MISSES)
    return { query: { concept: 'puzzleStruggle', game } };
  if (misses === 1 && !easy)
    return { query: { concept: 'puzzleWrong', topic, game } };
  return QUIET;
}

function solve(
  effort: PracticeEffort,
  event: Extract<PracticeEvent, { kind: 'solved' }>
): PracticeVoice {
  const struggled = effort.misses >= STRUGGLE_MISSES;
  if (!event.packComplete && !struggled && effort.easy) return QUIET;
  return {
    query: {
      concept: 'puzzleSolved',
      game: effort.game,
      packComplete: !!event.packComplete,
      retried: struggled,
      usedHint: effort.hinted,
      multipleMoves: !!event.multipleMoves,
    },
  };
}

export function practiceVoice(
  event: PracticeEvent,
  effort: PracticeEffort
): PracticeVoice {
  switch (event.kind) {
    case 'started':
      return effort.easy
        ? QUIET
        : { query: { concept: 'puzzleStarted', game: effort.game } };
    case 'step':
      return effort.easy || !event.line
        ? QUIET
        : { query: { concept: 'puzzleProgress' } };
    case 'wrong':
      return setback(effort, event.topic);
    case 'hint':
      return { query: { concept: 'puzzleHint', solution: event.solution } };
    case 'revealed':
      return { query: { concept: 'puzzleRevealed' } };
    case 'solved':
      return solve(effort, event);
    default:
      return QUIET;
  }
}

/** The same policy for a lesson: retries are its misses. */
export function lessonSetback(retries: number, hinted: boolean): PracticeVoice {
  if (retries === STUCK_MISSES && !hinted)
    return { query: { concept: 'lessonStuck' }, pointAtHint: true };
  if (retries === STRUGGLE_MISSES)
    return { query: { concept: 'lessonStruggle' } };
  if (retries === 1)
    return { query: { concept: 'lessonAttempt', firstMiss: true } };
  return QUIET;
}

/** How far under the player's rating a rated puzzle counts as easy. */
export const EASY_RATING_MARGIN = 250;

/**
 * A rated puzzle (chess) the player should see at a glance: well under their
 * rating, or a single move at or under it.
 */
export function easyRatedPuzzle(puzzle: {
  readonly solverMoves: number;
  readonly rating: number;
  readonly playerRating: number;
}): boolean {
  const rated = puzzle.rating > 0 && puzzle.playerRating > 0;
  if (!rated) return puzzle.solverMoves <= 1;
  const margin = puzzle.solverMoves <= 1 ? 0 : EASY_RATING_MARGIN;
  return puzzle.rating <= puzzle.playerRating - margin;
}

const EASY_LABELS: ReadonlySet<string> = new Set(['beginner', 'easy']);

/** A content puzzle labelled for beginners. Unlabelled puzzles are not easy. */
export function easyDifficulty(label: string | null | undefined): boolean {
  return EASY_LABELS.has((label ?? '').trim().toLowerCase());
}

/** The hint controls' coach targets: a game's own action bar and a puzzle's. */
export const HINT_TARGETS = ['hint', 'request-hint'] as const;

/** The query and spotlight a practice prompt carries. */
export function practicePrompt(voice: PracticeVoice) {
  return {
    query: voice.query,
    focus: voice.pointAtHint ? { targets: HINT_TARGETS } : undefined,
  };
}
