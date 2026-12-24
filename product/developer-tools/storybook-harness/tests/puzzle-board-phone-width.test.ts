import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// regression: puzzle-board-shrunk-on-phone
test('puzzle boards fit both dimensions and preserve their aspect ratio', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-ui-client/src/puzzle-screen/puzzle-screen.module.css'
    ),
    'utf8'
  );
  expect(css).toContain(
    'width: min(100%, 100cqb * var(--ui-play-aspect-ratio))'
  );
  expect(css).toContain('aspect-ratio: var(--ui-play-aspect-ratio)');
  expect(css).not.toContain('dvh');
});
