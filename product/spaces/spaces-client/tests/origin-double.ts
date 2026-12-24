import {
  createAlwaysAvailableOrigin,
  type OriginAvailability,
  type OriginAvailabilityPhase,
} from '@platform/http-client-shared/origin-availability';

export function createOriginDouble(initial: OriginAvailabilityPhase): {
  readonly availability: OriginAvailability;
  readonly setPhase: (phase: OriginAvailabilityPhase) => void;
} {
  let phase = initial;
  const listeners = new Set<() => void>();
  const base = createAlwaysAvailableOrigin();
  return {
    availability: {
      ...base,
      getSnapshot: () => ({ phase, lastLatencyMs: null, healthUrl: '' }),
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
