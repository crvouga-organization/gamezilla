import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// regression: short-landscape-command-bar-shifts-board
test('short screens reserve the full command row and safe inset', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-ui-client/src/game-session-layout/game-session-layout.module.css'
    ),
    'utf8'
  );
  expect(css).toMatch(
    /--controls-room: calc\(7rem \+ env\(safe-area-inset-bottom/
  );
  expect(css).toContain(
    '--controls-room: calc(4.5rem + env(safe-area-inset-bottom, 0px));'
  );
  expect(css).toContain('var(--board-room) var(--controls-room)');
});
