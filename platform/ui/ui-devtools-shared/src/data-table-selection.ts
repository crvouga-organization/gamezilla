export function selectKeys(
  selected: readonly string[],
  keys: readonly string[]
): readonly string[] {
  if (keys.length === 1 && keys[0] !== undefined && selected.includes(keys[0]))
    return selected;
  const next = new Set(selected);
  for (const key of keys) next.add(key);
  return [...next];
}

export function deselectKeys(
  selected: readonly string[],
  keys: readonly string[]
): readonly string[] {
  const removed = new Set(keys);
  return selected.filter((key) => !removed.has(key));
}

export function pageSelectionState(
  pageKeys: readonly string[],
  selectedKeys: readonly string[]
): { readonly all: boolean; readonly some: boolean } {
  if (pageKeys.length === 0) {
    return { all: false, some: false };
  }
  const selected = new Set(selectedKeys);
  let count = 0;
  for (const key of pageKeys) {
    if (selected.has(key)) count += 1;
  }
  return {
    all: count === pageKeys.length,
    some: count > 0 && count < pageKeys.length,
  };
}
