export function inTurn<T>(items: readonly T[], turn: number): readonly T[] {
  if (items.length === 0) return [];
  const start = turn % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}
