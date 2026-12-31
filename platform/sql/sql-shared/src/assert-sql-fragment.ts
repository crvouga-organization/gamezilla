import { assert } from '@platform/assert-shared/singleton';

export function assertNoSqlStatementBoundary(
  text: string,
  label: string,
  context: Record<string, unknown> = { text }
): void {
  assert.ok(
    !text.includes(';'),
    `${label}: semicolons forbidden (statement boundary)`,
    context
  );
  assert.ok(!text.includes('--'), `${label}: line comments forbidden`, context);
  assert.ok(
    !text.includes('/*'),
    `${label}: block comments forbidden`,
    context
  );
}

export function assertBalancedSqlParens(
  text: string,
  label: string,
  context: Record<string, unknown>
): void {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    assert.ok(
      depth >= 0,
      `${label}: unbalanced parentheses (extra closing paren)`,
      { ...context, position: i }
    );
  }
  assert.ok(
    depth === 0,
    `${label}: unbalanced parentheses (unclosed open paren)`,
    { ...context, unclosed: depth }
  );
}
