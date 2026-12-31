import { expect, test } from 'bun:test';
import { semanticFindings } from './semantic-boundary';

const text =
  "import { Button } from '@radix-ui/button'; const view = <div className='p-4' />";

test.each([
  'apps/review-console/src/guide.tsx',
  'apps/factory-console/src/main.tsx',
  'platform/factory/factory-console-harness/src/shell.tsx',
])('a React tool may use its own UI library in %s', (path) => {
  expect(semanticFindings({ path, text })).toEqual([]);
});

test('the same source is rejected in a product package', () => {
  const path = 'product/auth/auth-client/src/settings.tsx';
  const kinds = semanticFindings({ path, text }).map((hit) => hit.kind);
  expect(kinds).toContain('ui-library');
  expect(kinds).toContain('intrinsic');
});
