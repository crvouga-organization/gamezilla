import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sheet = readFileSync(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'fixed-stage.module.css'
  ),
  'utf8'
);

function block(after: string): string {
  const start = sheet.indexOf(after);
  if (start < 0) return '';
  return sheet.slice(start, sheet.indexOf('}', start));
}

// regression: health-4034-turn-pill-shrinks-when-wording-changes
test('the only turn pill on the status line keeps one width when its wording changes', () => {
  const onlyChild = block('& > [data-component="GameTurnPill"]:only-child {');
  expect(onlyChild).toMatch(/(?:^|\n)\s*width: 100%;/);
  expect(onlyChild).toContain('flex: 1 1 auto;');
  const surface = block('& > [data-turn-pill-surface] {');
  expect(surface).toMatch(/(?:^|\n)\s*width: 100%;/);
});
