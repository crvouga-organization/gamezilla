import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export type Mode = 'daily' | 'timed' | 'survival';
export type Run = {
  readonly mode: Mode;
  readonly deadline: number | null;
  readonly day: number;
  readonly count: number;
  readonly correct: number;
  readonly streak: number;
  readonly mistakes: number;
};
export function startRun(mode: Mode, now: number): Run {
  return {
    mode,
    deadline: mode === 'timed' ? now + 180000 : null,
    day: Math.floor(now / 86400000),
    count: 0,
    correct: 0,
    streak: 0,
    mistakes: 0,
  };
}
export function runIndex(run: Run, size: number) {
  if (run.mode !== 'daily') return run.count;
  assert.positiveInteger(
    size,
    'daily study deck size must be a positive integer'
  );
  return run.day % size;
}
export function ended(run: Run, size: number, now: number) {
  return (
    run.count >= size ||
    run.mistakes >= 3 ||
    (run.mode === 'daily' && run.count > 0) ||
    (run.deadline !== null && now >= run.deadline)
  );
}
export function scoreRun(
  run: Run,
  round: number,
  size: number,
  { correct, now }: { correct: boolean; now: number }
): Run {
  if (round !== run.count || ended(run, size, now)) return run;
  return {
    ...run,
    count: run.count + 1,
    correct: run.correct + Number(correct),
    streak: correct ? run.streak + 1 : 0,
    mistakes: run.mistakes + Number(!correct),
  };
}
