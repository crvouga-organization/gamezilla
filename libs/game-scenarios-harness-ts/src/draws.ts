import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Rng } from '@pkgs/harness-root-shared-ts/rng';

const MODULUS = 2_147_483_647;
const REMAINDERS = 2_147_483_646;
const MULTIPLIER = 16_807;
const PICKS = 1_000;

export function nextPick(pick: number): number {
  return ((Math.abs(pick) % REMAINDERS) * MULTIPLIER + 11) % MODULUS;
}

export function drawsFrom(pick: number): () => number {
  let state = nextPick(pick + 1);
  return () => {
    state = nextPick(state);
    return state / MODULUS;
  };
}

export function pickBelow(count: number, pick: number): number {
  assert.positiveInteger(count, 'a pick needs something to pick from');
  return pick % count;
}

export function chosen<T>(options: readonly T[], pick: number): T {
  return present(
    options[pickBelow(options.length, pick)],
    'a pick names an option'
  );
}

export function anyPick(rng: Rng): number {
  return Math.floor(rng.next() * PICKS);
}

export function anyOf<T>(options: readonly T[], rng: Rng): T {
  return chosen(options, anyPick(rng));
}
