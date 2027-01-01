import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('the drawing fills the arena without an extra frame', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/trail-arena/trail-arena.module.css'),
    'utf8'
  );
  const rule = (selector: string): string => {
    const open = css.indexOf('{', css.indexOf(`\n${selector} {`));
    return css.slice(open + 1, css.indexOf('}', open));
  };
  expect(css).toMatch(/\.arena \{[^}]*background:\s*none;/);
  expect(rule('.drawing')).toMatch(/width:\s*100%;/);
  expect(rule('.trail')).not.toMatch(/\bfilter\s*:/);
});

test('the waiting message, countdown and steering hint keep stable horizontal bounds', () => {
  const overlay = readFileSync(
    join(import.meta.dirname, '../src/trail-arena/arena-overlay.module.css'),
    'utf8'
  );
  const race = readFileSync(
    join(import.meta.dirname, '../src/race/race.module.css'),
    'utf8'
  );
  expect(overlay).toMatch(/\.banner \{[^}]*width: min\(100%, 22rem\);/);
  expect(overlay).toMatch(/\.banner \{[^}]*align-items: stretch;/);
  expect(race).toMatch(/\.hint > span:only-child \{\s*flex: 1;/);
});
