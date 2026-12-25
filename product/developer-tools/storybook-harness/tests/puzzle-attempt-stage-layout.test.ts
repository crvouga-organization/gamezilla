import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (file: string): string =>
  readFileSync(join(import.meta.dirname, file), 'utf8');

const FIXED_STAGE = source(
  '../../../play/game-ui-client/src/game-session-layout/fixed-stage.module.css'
);
const SIDE_RAIL = source(
  '../../../play/game-ui-client/src/game-session-layout/side-rail.module.css'
);
const COMMAND_BAR = source(
  '../../../play/game-ui-client/src/game-session-layout/command-bar.module.css'
);
const TILE_BOARD = source(
  '../../../play/game-board-ui-client/src/tile-board/tile-board.module.css'
);

test('wide puzzle attempts use the same sidebar actions as other games', () => {
  expect(COMMAND_BAR).not.toContain('data-puzzle-attempt');
  expect(SIDE_RAIL).toContain('grid-area: 6 / 2');
});

test('the workspace inherits its height from the board cell', () => {
  expect(FIXED_STAGE).toContain('--board-fit-block-size: 100cqb');
  expect(TILE_BOARD).toMatch(
    /\.board\[data-size="fill"\]\s*\{[^}]*box-shadow:\s*var\(--ui-elev-inset\),\s*var\(--ui-elev-card\);/
  );
});

test('wide puzzle boards shrink to their own room instead of scrolling', () => {
  expect(FIXED_STAGE).toContain('container: arena-room / size;');
  expect(FIXED_STAGE).toContain('overflow: clip;');
});

test('the bottom command bar stays in view when a result dialog opens', () => {
  expect(FIXED_STAGE).not.toMatch(
    /\.commands\[data-empty="true"\]\s*\{[^}]*background:\s*transparent;/
  );
  expect(FIXED_STAGE).not.toMatch(
    /\.commands\[data-empty="true"\]\s*\{[^}]*border-color:\s*transparent;/
  );
  const inertRule = /\.commands\[inert\]\s*\{([^}]*)\}/.exec(FIXED_STAGE);
  expect(inertRule).not.toBeNull();
  const body = inertRule?.[1] ?? '';
  expect(body).toContain('pointer-events: none;');
  expect(body).not.toMatch(/visibility:\s*hidden\b/);
  expect(body).not.toMatch(/display:\s*none\b/);
  expect(body).not.toMatch(/opacity:\s*0(?:\.0+)?\s*;/);
});
