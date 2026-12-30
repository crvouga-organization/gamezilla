import { assert } from '@platform/assert-shared/singleton';
import {
  assertBalancedSqlParens,
  assertNoSqlStatementBoundary,
} from './assert-sql-fragment';

export function assertOrderByFragment(
  fragment: string
): asserts fragment is string {
  assert.ok(typeof fragment === 'string', 'ORDER BY: not a string', {
    fragment,
  });

  const trimmed = fragment.trim();

  if (trimmed.length === 0) {
    return;
  }

  assert.ok(
    /^ORDER BY\b/i.test(trimmed),
    'ORDER BY: must start with ORDER BY',
    { fragment }
  );

  const body = trimmed.slice('ORDER BY'.length);

  assert.ok(
    body.trim().length > 0,
    'ORDER BY: must specify at least one column',
    { fragment }
  );

  assertNoSqlStatementBoundary(body, 'ORDER BY', { fragment });

  assert.ok(
    !body.includes('?'),
    'ORDER BY: parameter placeholders forbidden (fragment is interpolated, not parameterized)',
    { fragment }
  );

  const FORBIDDEN_KEYWORDS =
    /\b(UNION|INTERSECT|EXCEPT|SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|VACUUM|EXPLAIN|INTO|FROM|WHERE|HAVING|GROUP|LIMIT|OFFSET|SET|VALUES)\b/i;
  assert.ok(
    !FORBIDDEN_KEYWORDS.test(body),
    'ORDER BY: contains forbidden SQL keyword',
    { fragment, matched: body.match(FORBIDDEN_KEYWORDS)?.[0] }
  );

  assertBalancedSqlParens(body, 'ORDER BY', { fragment });
}
