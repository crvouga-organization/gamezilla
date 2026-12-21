import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export function partition<T>(
  items: readonly T[],
  parts: number
): readonly (readonly T[])[] {
  assert.positive(parts, 'partitions must be positive');
  assert.positiveInteger(parts, 'partitions must be a positive integer');
  const buckets = Array.from({ length: parts }, (): T[] => []);
  for (const [at, item] of items.entries()) buckets[at % parts]?.push(item);
  return buckets;
}

export function chunk<T>(
  items: readonly T[],
  size: number
): readonly (readonly T[])[] {
  assert.positiveInteger(size, 'chunks must hold at least one item');
  const count = Math.ceil(items.length / size);
  assert.nonNegativeInteger(count, 'chunk count must be a count');
  return Array.from({ length: count }, (_, index) =>
    items.slice(index * size, (index + 1) * size)
  );
}
