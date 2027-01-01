import type { MatchmakingStatsResult } from '@product/game-matchmaking-shared/profile-match-queries';
import { timeControlOf } from '@product/game-matchmaking-shared/time-control';

export type ClockQueue = NonNullable<
  MatchmakingStatsResult['searchingAt']
>[number];

const MOVES_COUNTED = 40;

function gameAndPreset(control: string): string {
  return control.slice(0, control.lastIndexOf('/') + 1);
}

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
  if (!asked) return null;
  const length = lengthOf(asked);
  if (length === null) return null;
  const setup = gameAndPreset(asked);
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
          gameAndPreset(queue.timeControl) === setup &&
          lengthOf(queue.timeControl) !== null
      )
      .toSorted(
        (a, b) => apart(a) - apart(b) || b.searching - a.searching
      )[0] ?? null
  );
}
