export function changedAt(times: readonly (number | null)[]): {
  readonly changedAtMs?: number;
} {
  const known = times.filter(
    (time): time is number => time !== null && Number.isFinite(time)
  );
  return known.length === 0 ? {} : { changedAtMs: Math.max(...known) };
}
