import { anyPick, nextPick } from '@product/game-scenarios-harness/draws';
import { defineAction } from '@platform/test-runtime-shared/define-action';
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
  takeHints,
];
