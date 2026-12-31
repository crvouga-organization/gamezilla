export function normalizeSearchQuery(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim().toLowerCase();
}
