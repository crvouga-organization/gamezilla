import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('the short fleet layout overrides the shared player-only grid before moving the board to row two', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../src/battleship-target-layout/battleship-target-layout.module.css'
    ),
    'utf8'
  );
  const short = css.replace(/\s+/g, ' ').split('(height < 480px)')[1];
  expect(short).toMatch(
    /\[data-game-column\] > \[data-game-fixed\]:where\(:not\(\[data-bot-result\], \[data-game-replay\]\)\):has\(\s*\[data-game-board-stage\] \[data-paired-panels\] \.whole\s*\) \{\s*grid-template-rows: max-content minmax\(var\(--fleet-minimum, 370px\), 1fr\)/
  );
  expect(short).toMatch(
    /&:has\(\[data-battleship-rounds="salvo"\]\) \{\s*--fleet-minimum: 390px;/
  );
});

const quoridorCss = readFileSync(
  join(
    import.meta.dirname,
    '../src/cell-grid-board/cell-grid-board-quoridor.module.css'
  ),
  'utf8'
);

test('Quoridor coordinates stay legible on small boards and over pawns', () => {
  const corner =
    /\[data-board-theme="quoridor"\]\s+\[data-corner\]\s*\{([^}]+)\}/.exec(
      quoridorCss
    )?.[1];
  expect(corner).toBeDefined();
  expect(corner).toMatch(/font-size:\s*max\(\s*var\(--ui-font-size-xs\),/);
  expect(corner).toContain('color: var(--quoridor-rail);');
  expect(corner).not.toContain('opacity:');
  expect(corner).toContain(
    '-webkit-text-stroke: var(--ui-ring-edge) var(--quoridor-bed);'
  );
  expect(corner).toContain('paint-order: stroke fill;');
});

test('quoridor and word-tile boards size cells from one board container rather than per-cell CSS containers', () => {
  const wordTilesCss = readFileSync(
    join(
      import.meta.dirname,
      '../src/word-tile-board/word-tile-board.module.css'
    ),
    'utf8'
  );
  const quoridorBoardCss = readFileSync(
    join(
      import.meta.dirname,
      '../../../games/quoridor/quoridor-board-client/src/board.css'
    ),
    'utf8'
  );

  expect(quoridorCss).toMatch(
    /\.board\[data-board-theme="quoridor"\]\s*\{[^}]*container-type:\s*inline-size;/
  );
  expect(quoridorCss).not.toMatch(
    /\[data-cell\]\s*\{[^}]*container-type:\s*inline-size;/
  );
  expect(quoridorBoardCss).toMatch(
    /\[data-board-theme="quoridor"\]\[data-fill\]\s*\{[^}]*container-type:\s*size;/
  );
  expect(quoridorBoardCss).not.toMatch(
    /\[data-cell\]\s*\{[^}]*container-type:\s*size;/
  );

  expect(wordTilesCss).toMatch(
    /\.board\s*\{[^}]*container-type:\s*inline-size;/
  );
  expect(wordTilesCss).not.toMatch(
    /\.cell[^{]*\{[^}]*container-type:\s*inline-size;/
  );
});

test('real-time SVG arenas contain layout and style inside their drawing surfaces', () => {
  const paddleCss = readFileSync(
    join(import.meta.dirname, '../src/paddle-court/paddle-court.module.css'),
    'utf8'
  );
  const trailCss = readFileSync(
    join(import.meta.dirname, '../src/trail-arena/trail-arena.module.css'),
    'utf8'
  );

  expect(paddleCss).toMatch(/\.court\s*\{[^}]*contain:\s*layout style;/);
  expect(paddleCss).toMatch(/\.drawing\s*\{[^}]*contain:\s*layout style;/);
  expect(trailCss).toMatch(/\.drawing\s*\{[^}]*contain:\s*layout style;/);
});
