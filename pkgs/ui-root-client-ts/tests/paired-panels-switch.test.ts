import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('the switch follows the panels when placed below', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/paired-panels/paired-panels.module.css'),
    'utf8'
  );
  expect(css).toMatch(
    /\.pair\[data-switch-placement="below"\] > \.switch \{\s*order: 1;/
  );
});
// regression: battleship-phone-switch-full-width
test('on a phone the switch under the grid is a compact control, centred', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/paired-panels/paired-panels.module.css'),
    'utf8'
  );
  expect(css).toMatch(
    /\.pair\[data-switch-placement="below"\] > \.switch \{\s*order: 1;\s*justify-self: center;\s*width: min\(100%, 18rem\);/
  );
});
