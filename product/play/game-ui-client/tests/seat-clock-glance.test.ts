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
