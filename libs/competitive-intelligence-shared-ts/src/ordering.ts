export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function byId(
  a: { readonly id: string },
  b: { readonly id: string }
): number {
  return compareText(a.id, b.id);
}
