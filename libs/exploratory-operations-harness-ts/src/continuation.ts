import type { Generation } from '@libs/exploratory-testing-harness-ts/generation';

export type ContinuationFacts = {
  readonly branch: string;
  readonly generation: Generation | null;
  readonly waitingHere: number;
  readonly waitingElsewhere: number;
};

export type Continuation = {
  readonly go: boolean;
  readonly why: string;
};

const SHORTEST_MS = 8 * 60_000;
const BUSY_AT = 3;

export function continuation({
  branch,
  generation,
  waitingHere,
  waitingElsewhere,
}: ContinuationFacts): Continuation {
  const stop = (why: string): Continuation => ({ go: false, why });
  if (branch !== 'main')
    return stop('only runs on main continue by themselves');
  if (generation === null) return stop('this run left no generation behind');
  const lasted =
    Date.parse(generation.endedAt) - Date.parse(generation.startedAt);
  if (lasted < SHORTEST_MS || generation.volume.scenarios === 0)
    return stop(
      'this run ended too early to repeat it at once, so the schedule tries again later'
    );
  if (waitingHere > 0) return stop('another run is already waiting to start');
  if (waitingElsewhere >= BUSY_AT)
    return stop(
      `${String(waitingElsewhere)} other runs are waiting for a runner, so the schedule continues later`
    );
  return { go: true, why: 'the next generation starts now' };
}
