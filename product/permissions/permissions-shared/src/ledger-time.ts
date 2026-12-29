export const USED_ALLOWANCE_KEPT_MS = 100 * 86_400_000;

export function sqlWindowStartIso(startMs: number): string {
  return new Date(startMs).toISOString().replace('T', ' ');
}

export function ledgerTimeMs(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return Number.NaN;
  const iso = value
    .trim()
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00');
  return Date.parse(iso);
}

export function unitsSince(
  rows: readonly { readonly amount: unknown; readonly consumed_at: unknown }[],
  startMs: number
): number {
  let used = 0;
  for (const row of rows) {
    const at = ledgerTimeMs(row.consumed_at);
    if (!Number.isFinite(at)) return Number.NaN;
    if (at < startMs) continue;
    const raw = row.amount;
    const amount =
      typeof raw === 'string' && /^[1-9]\d*$/.test(raw) ? Number(raw) : raw;
    if (
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      amount < 1
    )
      return Number.NaN;
    used += amount;
  }
  return used;
}
