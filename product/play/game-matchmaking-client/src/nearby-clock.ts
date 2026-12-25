import type { MatchmakingStatsResult } from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { timeControlOf } from '@libs/game-matchmaking-shared-ts/time-control';

export type ClockQueue = NonNullable<
  MatchmakingStatsResult['searchingAt']
>[number];

const MOVES_COUNTED = 40;

function lengthOf(control: string): number | null {
  const clock = timeControlOf(control);
  return clock === null || clock.daysPerMove > 0
    ? null
    : clock.minutes * 60 + clock.incrementSeconds * MOVES_COUNTED;
}

export function nearbyClock(
  asked: string | null | undefined,
  queues: readonly ClockQueue[]
): ClockQueue | null {
  const length = asked ? lengthOf(asked) : null;
  if (length === null) return null;
  const apart = (queue: ClockQueue): number =>
    Math.abs(
      Math.log(
        (lengthOf(queue.timeControl) ?? Number.NaN) / Math.max(1, length)
      )
    );
  return (
    queues
      .filter(
        (queue) =>
          queue.searching > 0 &&
          queue.timeControl !== asked &&
          lengthOf(queue.timeControl) !== null
      )
      .toSorted(
        (a, b) => apart(a) - apart(b) || b.searching - a.searching
      )[0] ?? null
  );
}
