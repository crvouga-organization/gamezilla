import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';

const READMISSION_BASE_MS = 5_000;
const READMISSION_MAX_MS = 60_000;
const MAX_READMISSION_ATTEMPTS = 8;

function readmissionDelayMs(
  attempt: number,
  random: Random | undefined
): number {
  assert.nonNegativeInteger(
    attempt,
    'readmission attempt must be non-negative'
  );
  const cap = Math.min(
    READMISSION_MAX_MS,
    READMISSION_BASE_MS * 2 ** Math.min(attempt, 6)
  );
  if (random === undefined) return cap;
  return Math.max(
    READMISSION_BASE_MS,
    Math.floor(cap * (0.5 + 0.5 * random()))
  );
}

export function createReadmission(args: {
  readonly clock: Clock;
  readonly reconnect: (() => void) | undefined;
  readonly random?: Random | undefined;
}) {
  let asking = false;
  let attempts = 0;
  let nextAllowedAt = Number.NEGATIVE_INFINITY;
  return {
    ask(): boolean {
      if (args.reconnect === undefined) return false;
      if (asking) return true;
      const now = args.clock.now();
      if (now >= nextAllowedAt + READMISSION_MAX_MS) attempts = 0;
      if (attempts >= MAX_READMISSION_ATTEMPTS) return false;
      if (now < nextAllowedAt) return false;
      asking = true;
      nextAllowedAt = now + readmissionDelayMs(attempts, args.random);
      attempts += 1;
      args.reconnect();
      return true;
    },
    admitted(): void {
      asking = false;
    },
  };
}
