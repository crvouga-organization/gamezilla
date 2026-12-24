import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';

export type Rng = {
  readonly next: () => number;
  readonly fork: (name: string) => Rng;
};

export function createRng(seed: number | bigint | string): Rng {
  return wrapSeeded(createSeededRng(seed));
}

function wrapSeeded(seeded: SeededRng): Rng {
  return {
    next: () => seeded.random(),
    fork(name) {
      return wrapSeeded(seeded.fork(name));
    },
  };
}

export function asSeededRng(
  rng: Rng & { readonly _seeded?: SeededRng }
): SeededRng {
  if (rng._seeded !== undefined) return rng._seeded;
  throw new Error(
    'Rng: no SeededRng backing; use createRng / recording wrappers'
  );
}

type RngInternal = Rng & { readonly _seeded: SeededRng };

export function createRngInternal(seed: number | bigint | string): RngInternal {
  const seeded = createSeededRng(seed);
  const wrap = (s: SeededRng): RngInternal => ({
    _seeded: s,
    next: () => s.random(),
    fork(name) {
      return wrap(s.fork(name));
    },
  });
  return wrap(seeded);
}
