import {
  createAlwaysAvailableOrigin,
  type OriginAvailability,
  type OriginAvailabilityPhase,
} from '@platform/http-client-shared/origin-availability';

export type OriginDoublePhase = OriginAvailabilityPhase | 'not-asked-yet';

export function createOriginDouble(initial: OriginDoublePhase): {
  readonly availability: OriginAvailability;
  readonly setPhase: (phase: OriginAvailabilityPhase) => void;
} {
  const notAskedYet = initial === 'not-asked-yet';
  let phase: OriginAvailabilityPhase =
    initial === 'not-asked-yet' ? 'unavailable' : initial;
  const listeners = new Set<() => void>();
  const base = createAlwaysAvailableOrigin();
  return {
    availability: {
      ...base,
      getSnapshot: () => ({
        phase,
        lastLatencyMs: null,
        healthUrl: '',
        notAskedYet,
      }),
      isKnownUnreachable: () => phase !== 'available',
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    setPhase: (next) => {
      phase = next;
      for (const listener of listeners) listener();
    },
  };
}
