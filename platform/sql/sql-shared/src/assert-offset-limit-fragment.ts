import { assert } from '@platform/assert-shared/singleton';
import { assertNoSqlStatementBoundary } from './assert-sql-fragment';

export function assertOffsetLimitFragment(
  fragment: string
): asserts fragment is string {
  assert.ok(typeof fragment === 'string', 'LIMIT/OFFSET: not a string', {
    fragment,
  });

  const trimmed = fragment.trim();
  if (trimmed.length === 0) return;

  assertNoSqlStatementBoundary(trimmed, 'LIMIT/OFFSET', { fragment });
  assert.ok(
    /^(?:LIMIT \?(?: OFFSET \?)?|OFFSET \?)$/i.test(trimmed),
    'LIMIT/OFFSET: must match "LIMIT ?", "OFFSET ?", or "LIMIT ? OFFSET ?"',
    { fragment }
  );
}
