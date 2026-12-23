import type { OriginAvailabilityPhase } from '@pkgs/http-client-shared-ts/origin-availability';

export type OriginRevalidate = {
  readonly sawUnavailable: boolean;
  readonly revalidate: boolean;
};

export function originRevalidate(input: {
  readonly sawUnavailable: boolean;
  readonly phase: OriginAvailabilityPhase;
}): OriginRevalidate {
  if (input.phase === 'unavailable') {
    return { sawUnavailable: true, revalidate: false };
  }
  if (input.phase === 'available' && input.sawUnavailable) {
    return { sawUnavailable: false, revalidate: true };
  }
  return { sawUnavailable: input.sawUnavailable, revalidate: false };
}
