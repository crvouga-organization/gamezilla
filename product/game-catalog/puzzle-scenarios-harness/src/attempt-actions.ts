import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { AttemptHistory } from '@product/game-puzzle-shared/attempt-types';
import { ATTEMPT_HISTORY_KEYFRAME } from '@product/game-puzzle-shared/attempt-types';
import { anyPick, nextPick } from '@product/game-scenarios-harness/draws';
import type { Attempt } from './attempt';
import {
  followHints,
  followSolution,
  here,
  isOnTheLine,
  isSolved,
  openPuzzle,
  play,
  redo,
  reopen,
  undo,
} from './attempt';

const QUARTERS = 4;
const FAR_BACK = 40;

function healthy({ doubts }: Attempt): boolean {
  return doubts.length === 0;
}

function repeated(
  attempt: Attempt,
  count: number,
  step: (attempt: Attempt) => void
): void {
  for (let done = 0; done < count && healthy(attempt); done += 1) step(attempt);
}

const follow = defineAction<Attempt, [number]>({
  name: 'followSolution',
  enabled: (attempt) =>
    healthy(attempt) &&
    isOnTheLine(attempt) &&
    attempt.cursor < attempt.puzzle.witness.length,
  weight: 4,
  sample: () => (rng) => [1 + (anyPick(rng) % QUARTERS)],
  act: (attempt, share) => {
    const left = attempt.puzzle.witness.length - attempt.cursor;
    followSolution(attempt, Math.ceil((left * share) / QUARTERS));
    attempt.note = 'followed the solution';
  },
});

const startAgain = defineAction<Attempt, []>({
  name: 'startAgain',
  enabled: (attempt) =>
    healthy(attempt) &&
    attempt.kept.length > 1 &&
    (!isOnTheLine(attempt) || isSolved(attempt)),
  weight: 1.5,
  act: (attempt) => {
    Object.assign(attempt, openPuzzle(attempt.game, attempt.puzzle));
    attempt.note = 'started again';
  },
});

const wander = defineAction<Attempt, [number, number]>({
  name: 'wander',
  enabled: healthy,
  weight: 4,
  sample: () => (rng) => [1 + (anyPick(rng) % 12), anyPick(rng)],
  act: (attempt, count, pick) => {
    let next = pick;
    const { game, puzzle } = attempt;
    repeated(attempt, count, () => {
      play(attempt, game.guide.stray(puzzle, here(attempt).state, next));
      next = nextPick(next);
    });
    attempt.note = 'wandered';
  },
});

const stepBack = defineAction<Attempt, [number]>({
  name: 'undo',
  enabled: healthy,
  weight: 2,
  sample: () => (rng) => [1 + (anyPick(rng) % FAR_BACK)],
  act: (attempt, count) => {
    repeated(attempt, Math.min(count, attempt.cursor + 1), undo);
    attempt.note = 'undid';
  },
});

const stepForward = defineAction<Attempt, [number]>({
  name: 'redo',
  enabled: (attempt) => healthy(attempt) && attempt.kept.length > 1,
  weight: 2,
  sample: () => (rng) => [1 + (anyPick(rng) % FAR_BACK)],
  act: (attempt, count) => {
    const later = attempt.kept.length - attempt.cursor;
    repeated(attempt, Math.min(count, later), redo);
    attempt.note = 'redid';
  },
});

const openAgain = defineAction<Attempt, []>({
  name: 'reopen',
  enabled: (attempt) => healthy(attempt) && attempt.kept.length > 1,
  weight: 1,
  act: (attempt) => {
    reopen(attempt);
    attempt.note = 'reopened';
  },
});

function incompleteSave(history: AttemptHistory, pick: number): string {
  const { entries, cursor } = history;
  const frame = cursor - (cursor % ATTEMPT_HISTORY_KEYFRAME);
  switch (pick % 4) {
    case 0:
      return JSON.stringify(history).slice(0, -1);
    case 1:
      return JSON.stringify({ ...history, entries: entries.slice(0, cursor) });
    default:
      return JSON.stringify({
        ...history,
        entries: entries.map((entry, at) =>
          at === (pick % 4 === 2 ? cursor : frame)
            ? { action: entry.action }
            : entry
        ),
      });
  }
}

const openIncompleteSave = defineAction<Attempt, [number]>({
  name: 'openIncompleteSave',
  enabled: healthy,
  sample: () => (rng) => [anyPick(rng) % 4],
  act: (attempt, pick) => {
    const { history, kept, cursor, hints } = attempt;
    attempt.interrupted.push({
      saved: JSON.stringify(history),
      kept,
      cursor,
      hints,
    });
    const saved = incompleteSave(history, pick);
    if (attempt.game.desk.reopen(saved) !== null)
      attempt.doubts.push({
        about: 'incomplete',
        claim: 'an incomplete saved attempt was accepted',
        evidence: saved,
      });
    attempt.note = 'read incomplete save';
  },
});

const takeHints = defineAction<Attempt, []>({
  name: 'followHints',
  enabled: (attempt) =>
    healthy(attempt) &&
    attempt.game.content.hint !== undefined &&
    isOnTheLine(attempt) &&
    !isSolved(attempt),
  weight: 1,
  act: (attempt) => {
    followHints(attempt);
    attempt.note = 'followed the hints';
  },
});

export const ATTEMPT_ACTIONS = [
  follow,
  startAgain,
  wander,
  stepBack,
  stepForward,
  openAgain,
  openIncompleteSave,
  takeHints,
];
