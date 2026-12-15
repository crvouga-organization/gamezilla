import type { DialogueQuery } from '@pkgs/dialogue-root-shared-ts/response-rules';

export type PracticeEvent =
  | { readonly kind: 'started' }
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
  readonly easy: boolean;
  readonly misses: number;
  readonly hinted: boolean;
};

export const SETBACK = {
  puzzle: { struggle: 'puzzleStruggle', stuck: 'puzzleStuck' },
  lesson: { struggle: 'lessonStruggle', stuck: 'lessonStuck' },
} as const;

export const STRUGGLE_MISSES = 2;
export const STUCK_MISSES = 3;

export type PracticeVoice = {
  readonly query: DialogueQuery;
  readonly pointAtHint?: boolean;
};

const QUIET: PracticeVoice = { query: { concept: 'observing' } };

function setback(effort: PracticeEffort, topic: string | undefined) {
  const { game, misses, hinted, easy } = effort;
  if (misses === STUCK_MISSES && !hinted)
    return {
      query: { concept: SETBACK.puzzle.stuck, game },
      pointAtHint: true,
    };
  if (misses === STRUGGLE_MISSES)
    return { query: { concept: SETBACK.puzzle.struggle, game } };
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

export function lessonSetback(lesson: {
  readonly retries: number;
  readonly hinted: boolean;
}): PracticeVoice {
  const { retries, hinted } = lesson;
  if (retries === STUCK_MISSES && !hinted)
    return { query: { concept: SETBACK.lesson.stuck }, pointAtHint: true };
  if (retries === STRUGGLE_MISSES)
    return { query: { concept: SETBACK.lesson.struggle } };
  if (retries === 1)
    return { query: { concept: 'lessonAttempt', firstMiss: true } };
  return QUIET;
}

export const EASY_RATING_MARGIN = 250;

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

export function easyDifficulty(label: string | null | undefined): boolean {
  return EASY_LABELS.has((label ?? '').trim().toLowerCase());
}

export const HINT_TARGETS = ['hint', 'request-hint'] as const;

export function practicePrompt(voice: PracticeVoice) {
  return {
    query: voice.query,
    focus: voice.pointAtHint ? { targets: HINT_TARGETS } : undefined,
  };
}
