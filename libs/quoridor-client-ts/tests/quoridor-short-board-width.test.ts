import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

const board = join(
  dirname(
    Bun.resolveSync('@pkgs/quoridor-board-client-ts/position', import.meta.dir)
  ),
  'board.css'
);

test('a height-fitted board is not capped narrower than the width its padding assumes', async () => {
  const css = await Bun.file(board).text();
  const rule =
    /& \[data-board-theme="quoridor"\]\[data-fill\] \{\s*--grid-width:[^;]*;([^}]*)\}/.exec(
      css
    );
  // padding-inline centres a grid sized from the full surface width, so a
  // narrower 65dvh cap left 22px squares that missed the 24px touch minimum.
  expect(rule?.[1]).toMatch(/max-width:\s*none;/);
  expect(rule?.[1]).toMatch(/padding-inline:/);
});
