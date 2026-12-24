import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// regression: quoridor-tablet-board-clips-tools
test('the Quoridor board leaves each tool row a control and its gap', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-board-ui-client/src/cell-grid-board/cell-grid-board-quoridor.module.css'
    ),
    'utf8'
  ).replace(/\s+/g, ' ');
  expect(css).toContain(
    '--under: calc(var(--ui-control-size-md) + var(--ui-space-1));'
  );
  expect(css).toContain(
    '--under: calc((var(--ui-control-size-md) + var(--ui-space-1)) * 3);'
  );
  expect(css).toContain(
    'calc(100cqb - var(--quoridor-tool-room, var(--under)))'
  );
});

// regression: quoridor-wall-box-shrinks-board
test('only the pressed precise tool row, not the wall box, buys a third row', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-board-ui-client/src/cell-grid-board/cell-grid-board-quoridor.module.css'
    ),
    'utf8'
  ).replace(/\s+/g, ' ');
  expect(css).toContain(
    '[data-quoridor-surface]:has(~ [data-quoridor-tools] [aria-pressed])'
  );
  expect(css).not.toContain('[data-quoridor-surface]:has(~ * [aria-pressed])');
});

test('desktop coordinate mode keeps routes above the board and pairs tools with confirmation', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../play/game-board-ui-client/src/cell-grid-board/cell-grid-board-quoridor.module.css'
    ),
    'utf8'
  ).replace(/\s+/g, ' ');
  const desktop = css.slice(
    css.indexOf('[data-quoridor-mode]:has(> [data-quoridor-coordinates])')
  );
  expect(desktop).toContain(
    '& > [data-quoridor-routes] { grid-area: 1 / 1 / 2 / -1; }'
  );
  expect(desktop).toContain(
    '& > [data-quoridor-surface] { grid-area: 2 / 1 / 3 / -1; }'
  );
  expect(desktop).toContain('& > [data-quoridor-tools] { grid-area: 3 / 1;');
  expect(desktop).toContain(
    '& > [data-quoridor-confirmation] { grid-area: 3 / 2;'
  );
  expect(desktop).toContain(
    '& > [data-quoridor-coordinates] { grid-area: 4 / 1 / 5 / -1; }'
  );
});
