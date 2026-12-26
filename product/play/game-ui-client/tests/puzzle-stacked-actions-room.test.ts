import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(
  join(import.meta.dirname, '../src/game-session-layout/side-rail.module.css'),
  'utf8'
).replace(/\s+/g, ' ');

test('two stacked puzzle actions get the taller controls row, a single command bar keeps the short one', () => {
  expect(css).toContain(
    '&:has([data-game-tools]), &:has([data-component="PuzzleActions"] > * > button + button) { --controls-room: calc(7rem + env(safe-area-inset-bottom, 0px)); }'
  );
});
