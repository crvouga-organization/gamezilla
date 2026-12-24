import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// regression: puzzle-title-off-breadcrumb
test('the shared sidebar starts at the top edge beside the board', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-ui-client/src/game-session-layout/side-rail.module.css'
    ),
    'utf8'
  );
  expect(css).toContain('inset-block-start: 0;');
  expect(css).toContain('grid-area: 1 / 1 / -1;');
  expect(css).toContain('grid-area: 1 / 2 / -1;');
});
