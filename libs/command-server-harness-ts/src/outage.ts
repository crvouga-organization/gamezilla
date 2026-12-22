import { assert } from '@pkgs/assert-root-shared-ts/singleton';

const DEEPEST_CAUSE = 8;

export class Outage extends Error {
  constructor(what: string) {
    assert.ok(what.length > 0, 'an outage says what cannot be reached');
    super(what);
    this.name = 'Outage';
  }
}

function isOutage(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < DEEPEST_CAUSE; depth += 1) {
    if (current instanceof Outage) return true;
    if (!(current instanceof Error)) return false;
    current = current.cause;
  }
  return false;
}

export function forgiveOutage(error: unknown): void {
  if (!isOutage(error)) throw error;
}
