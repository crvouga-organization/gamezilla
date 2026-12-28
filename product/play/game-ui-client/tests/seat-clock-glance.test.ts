import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-player-rail',
    'game-player-rail.module.css'
  )
).text();

test('a seat’s running clock reads from arm’s length, and every seat clock keeps one height so a turn moves nothing', () => {
  expect(css).toMatch(
    /\.chipTrailing \[data-component="GameClock"\] \{[^}]*min-height: calc\(var\(--ui-space-6\) \+ var\(--ui-space-1\)\);/
  );
  expect(css).toMatch(
    /\.chipTrailing \[data-component="GameClock"\]\[data-active="true"\] \{\s*& \[data-component="GameClockValue"\] \{\s*font-size: var\(--ui-font-size-xl\);/
  );
});

test('a pair of players uses one row above a phone board, including at 320px', () => {
  const pair = css.slice(0, css.indexOf('var(--game-seat-min'));
  expect(pair.slice(pair.lastIndexOf('@container game-column'))).toContain(
    '(width >= 880px)'
  );
  expect(css).toMatch(/\.playerRail > \* \{\s*flex: 1 1 0;/);
});
