import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'fixed-stage.module.css'
  )
).text();

// regression: side-rail-seats-cover-status-on-short-desktops
test('a short desktop side rail takes room from the seats, not the status or the actions', () => {
  expect(css).toMatch(
    /minmax\(0, auto\) minmax\(3\.5rem, 1fr\)\s+max-content;/
  );
  const seats =
    /& > \[data-game-players\] \{\s+grid-area: 3 \/ 2;([^}]*)\}/.exec(css)?.[1];
  expect(seats).toContain('align-self: stretch');
  expect(seats).toContain('overflow: hidden auto');
});
