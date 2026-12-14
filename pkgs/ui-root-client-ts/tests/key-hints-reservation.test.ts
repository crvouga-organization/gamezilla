import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('concealed hints retain their space', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/key-hints/key-hints.module.css'),
    'utf8'
  );
  expect(css).toMatch(
    /\.hints\[data-concealed="true"\] \{\s*visibility: hidden;\s*\}/
  );
});
