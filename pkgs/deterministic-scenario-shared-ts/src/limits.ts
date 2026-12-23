import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { ExecutionLimits } from './target';

export class Stalled extends Error {
  constructor(what: string, stallMs: number) {
    assert.positive(stallMs, 'a stall limit is a positive duration');
    super(`${what} did not finish within ${String(stallMs)} ms of wall time`);
    this.name = 'Stalled';
  }
}

export function withinLimits<T>(
  limits: ExecutionLimits | null,
  what: string,
  body: () => Promise<T>
): Promise<T> {
  if (limits === null) return body();
  const { timers, stallMs } = limits;
  return new Promise<T>((resolve, reject) => {
    const alarm = timers.setTimeout(
      () => reject(new Stalled(what, stallMs)),
      stallMs
    );
    body()
      .then(resolve, reject)
      .finally(() => timers.clearTimeout(alarm));
  });
}
