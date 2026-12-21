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
    /\.pair\[data-switch-placement="below"\] > \.switch \{\s*order: 1;\s*justify-self: center;\s*width: min\(100%, 24rem\);/
  );
});

test('in a tall portrait arena-room, wide paired panels stack in a single column of two rows', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/paired-panels/paired-panels.module.css'),
    'utf8'
  );
  const start = css.indexOf('@container arena-room');
  expect(start).toBeGreaterThan(-1);
  const stacked = css.slice(start);
  expect(stacked).toContain('grid-template-columns: minmax(0, 1fr);');
  expect(stacked).toContain('justify-items: center;');
  expect(stacked).toContain(
    '.pair[data-side-by-side="wide"] > .panel[data-shown="false"]'
  );
  expect(stacked).toContain(
    '.pair[data-side-by-side="wide"][data-has-actions="true"] .segments'
  );
});
