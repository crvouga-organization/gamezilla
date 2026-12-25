import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(
  join(import.meta.dirname, '../src/game-session-layout/side-rail.module.css'),
  'utf8'
).replace(/\s+/g, ' ');

// regression: puzzle-sprint-skip-overlaps-board
test('two stacked puzzle actions get the taller controls row, a single command bar keeps the short one', () => {
  expect(css).toContain(
    '&:has( [data-component="PuzzleActions"] > [data-component="StackVertical"] > button + button ) { --controls-room: calc(7rem + env(safe-area-inset-bottom, 0px)); }'
  );
});
