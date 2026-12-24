import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) =>
  readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
// regression: battleship-board-small-wide
test('wide, the Battleship board leaves only the room its switch and key take', () => {
  const css = read('game-ui.module.css');
  const paired = css.slice(css.indexOf('.stage [data-paired-panels]'));
  expect(paired).toMatch(
    /--game-board-chrome-block: calc\(328px \+ 2 \* var\(--ui-space-12\)\);/
  );
});

test('short-viewport expanded game actions leave room for three control rows', () => {
  const css = read('game-ui.module.css').replace(/\s+/g, ' ');
  expect(css).toContain(
    '.actions[data-reserve]:has([aria-expanded="true"]) { max-block-size: calc(3 * var(--ui-control-size-md) + var(--ui-space-5));'
  );
});
