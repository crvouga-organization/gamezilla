import type { Clock, Timers } from '@platform/clock-shared/types';
import { createHealthOriginAvailability } from '@platform/http-client-shared/origin-availability';
import { createOriginAwareFetch } from '@platform/http-client-shared/origin-aware-fetch';
import type { HttpFetch } from '@platform/http-client-shared/types';

export function harnessClientServerFetch(args: {
  readonly serverUrl: string;
  readonly fetch: HttpFetch;
  readonly clock: Clock;
  readonly timers: Timers;
}) {
  const availability = createHealthOriginAvailability({
    healthUrl: `${args.serverUrl}/api/health`,
    fetch: args.fetch,
    clock: args.clock,
    timers: args.timers,
  });
  return {
    availability,
    fetch: createOriginAwareFetch({
      fetch: args.fetch,
      availability,
    }),
  };
}
