import type { OriginAvailability } from '@platform/http-client-shared/origin-availability';
import { createAlwaysAvailableOrigin } from '@platform/http-client-shared/origin-availability';

const availabilityByEnv = new WeakMap<object, OriginAvailability>();

export function setOriginAvailability(
  env: object,
  availability: OriginAvailability
): void {
  availabilityByEnv.set(env, availability);
}

export function originAvailabilityFor(env: object): OriginAvailability {
  return availabilityByEnv.get(env) ?? createAlwaysAvailableOrigin();
}
