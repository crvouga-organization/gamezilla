/** The part of a selection that one of several machines records: `2/6`. */
export function shareOf<T>(
  items: readonly T[],
  shard: string | undefined
): readonly T[] {
  if (shard === undefined) return items;
  const match = /^(\d+)\/(\d+)$/.exec(shard);
  const part = Number(match?.[1]);
  const parts = Number(match?.[2]);
  if (match === null || part < 1 || part > parts)
    throw new Error(`--shard=${shard} is not <part>/<parts>`);
  return items.filter((_, position) => position % parts === part - 1);
}
