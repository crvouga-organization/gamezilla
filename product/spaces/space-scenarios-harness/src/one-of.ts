import { present } from '@platform/assert-shared/present';
import type { Gen } from '@platform/test-runtime-shared/gen';

export function oneOf<T>(choices: readonly T[]): Gen<T> {
  return (rng) =>
    present(choices[Math.floor(rng.next() * choices.length)], 'a choice');
}
