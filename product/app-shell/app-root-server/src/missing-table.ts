export function isMissingTable(error: unknown): boolean {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '42P01'
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /no such table|does not exist/i.test(message);
}
