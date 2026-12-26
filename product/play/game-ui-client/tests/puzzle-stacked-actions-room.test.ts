import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(
  join(import.meta.dirname, '../src/game-session-layout/side-rail.module.css'),
  'utf8'
).replace(/\s+/g, ' ');

test('puzzle actions keep the taller controls row through solving and the result', () => {
  expect(css).toContain(
    '&:has([data-game-tools]), &:has([data-component="PuzzleActions"]) { --controls-room: calc(7rem + env(safe-area-inset-bottom, 0px)); }'
  );
});
