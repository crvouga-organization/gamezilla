import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export function steppedIndices(
  start: number,
  end: number,
  step: number
): readonly number[] {
  assert.positive(step, 'steppedIndices step must be positive');
  const count = Math.max(0, Math.ceil((end - start) / step));
  return Array.from({ length: count }, (_, index) => start + index * step);
}
