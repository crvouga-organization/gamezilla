export type CheckStatus = 'PASS' | 'FAIL' | 'SKIP';

export interface CheckResult {
  readonly name: string;
  readonly status: CheckStatus;
  readonly summary: string;
  readonly details: readonly string[];
}

export function result(
  name: string,
  status: CheckStatus,
  summary: string,
  details: readonly string[] = []
): CheckResult {
  return { name, status, summary, details };
}

export function resultOf(
  name: string,
  errors: readonly string[],
  passed: string,
  failed: string
): CheckResult {
  return errors.length === 0
    ? result(name, 'PASS', passed)
    : result(name, 'FAIL', failed, errors);
}
