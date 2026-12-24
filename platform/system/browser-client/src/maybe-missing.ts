export function maybeMissing<T>(offered: T): NonNullable<T> | undefined {
  return offered ?? undefined;
}
