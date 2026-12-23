import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

const board = join(
  dirname(
    Bun.resolveSync('@platform/quoridor-board-client/position', import.meta.dir)
  ),
  'board.css'
);

test('a height-fitted board is not capped narrower than the width its padding assumes', async () => {
  const css = await Bun.file(board).text();
  const rule =
    /& \[data-board-theme="quoridor"\]\[data-fill\] \{\s*--grid-width:[^;]*;([^}]*)\}/.exec(
      css
    );
  expect(rule?.[1]).toMatch(/max-width:\s*none;/);
  expect(rule?.[1]).toMatch(/padding-inline:/);
});
