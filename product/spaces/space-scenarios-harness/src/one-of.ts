import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Gen } from '@pkgs/harness-root-shared-ts/gen';

export function oneOf<T>(choices: readonly T[]): Gen<T> {
  return (rng) =>
    present(choices[Math.floor(rng.next() * choices.length)], 'a choice');
}
