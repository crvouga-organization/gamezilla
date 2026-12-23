const MOST_BROWSERS_FOUR_CPUS_HOLD = 2;

export function storybookWorkers(value: string | undefined) {
  const trimmed = value?.trim();
  const limit = Number(
    trimmed !== undefined && trimmed.length > 0
      ? trimmed
      : MOST_BROWSERS_FOUR_CPUS_HOLD
  );
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Error('VERIFY_TEST_CONCURRENCY must be a positive integer');
  return Math.min(MOST_BROWSERS_FOUR_CPUS_HOLD, limit);
}
