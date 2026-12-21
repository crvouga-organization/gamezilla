import { type Accessor, createMemo } from 'solid-js';

export function idsThroughDrops(
  ids: Accessor<readonly string[]>,
  live: Accessor<boolean>
): Accessor<readonly string[]> {
  return createMemo<readonly string[]>((known) =>
    live() ? ids() : (known ?? [])
  );
}
