import type { Clock } from '@platform/clock-shared/types';

export type SpaceSessions = {
  readonly admit: (device: string) => number | null;
  readonly ended: (device: string) => boolean;
};

export function createSpaceSessions(
  clock: Clock,
  lengthMs: number | null
): SpaceSessions {
  const endsAt = new Map<string, number>();
  return {
    admit: (device) => {
      if (lengthMs === null) return null;
      const until = clock.now() + lengthMs;
      endsAt.set(device, until);
      return until;
    },
    ended: (device) =>
      (endsAt.get(device) ?? Number.POSITIVE_INFINITY) <= clock.now(),
  };
}
