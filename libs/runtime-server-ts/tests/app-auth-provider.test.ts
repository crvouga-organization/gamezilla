import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('the product auth provider reads the app account with the session', () => {
  const source = readFileSync(
    join(import.meta.dir, '../src/app-auth-provider.ts'),
    'utf8'
  );
  expect(source).toContain('linkAppAccount: true');
});
