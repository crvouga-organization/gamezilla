import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(
  join(
    import.meta.dirname,
    '../src/game-session-layout/game-session-layout.module.css'
  ),
  'utf8'
).replace(/\s+/g, ' ');

test('a puzzle reserves room for stacked commands through solving and the result', () => {
  expect(css).toContain(
    '&[data-puzzle-attempt] { --controls-room: calc(7rem + env(safe-area-inset-bottom, 0px));'
  );
  expect(css).not.toContain('[data-component="PuzzleActions"] button + button');
  expect(css).not.toContain('[data-component="PuzzleActions"]');
});
