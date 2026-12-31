// @io-wall-ok environment
import type { TimeZone } from '@platform/clock-shared/time-zones';

const VARIABLE = 'TZ';

function set(zone: string | undefined): void {
  if (zone === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = zone;
}

export function enterTimeZone(zone: TimeZone): () => void {
  const previous = process.env[VARIABLE];
  set(zone);
  return () => {
    set(previous);
  };
}
