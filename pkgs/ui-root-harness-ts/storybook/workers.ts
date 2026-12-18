const MOST_BROWSERS_FOUR_CPUS_HOLD = 2;

export function storybookWorkers(value: string | undefined) {
  const limit = Number(value?.trim() || MOST_BROWSERS_FOUR_CPUS_HOLD);
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error('VERIFY_TEST_CONCURRENCY must be a positive integer');
  return Math.min(MOST_BROWSERS_FOUR_CPUS_HOLD, limit);
}
