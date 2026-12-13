import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'side-rail.module.css'
  )
).text();

// regression: side-rail-seats-cover-status-on-short-desktops
test('a short desktop side rail takes room from the seats, not the status or the actions', () => {
  expect(css).toMatch(/minmax\(3rem,\s*1fr\)\s+auto auto/);
  expect(css).toMatch(
    /\[data-game-players\]\s*\{\s*grid-area: 3 \/ 2;[^}]*overflow: auto/
  );
  expect(css).toContain('grid-area: 6 / 2');
});
