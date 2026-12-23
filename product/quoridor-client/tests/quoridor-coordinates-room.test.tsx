import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

const board = join(
  dirname(
    Bun.resolveSync('@platform/quoridor-board-client/position', import.meta.dir)
  ),
  'board.css'
);

test('the coordinates layout never reserves the hidden command bar, however tall the phone', async () => {
  const css = await Bun.file(board).text();
  const rule = css.split(
    '@container game-column (width < 880px) and (height >= 440px) {'
  )[1];
  expect(rule?.split('\n}')[0]).toMatch(
    /\[data-quoridor-coordinates\][\s\S]*padding-block-end: env\(safe-area-inset-bottom, 0px\)/
  );
  expect(css).not.toContain('440px <= height <= 640px');
});

test('the wall coordinate row grows with wrapped labels instead of overlapping Cancel', async () => {
  const css = await Bun.file(board).text();
  const block = css.split('[data-quoridor-mode]:has(> [data-board-input])')[1];
  expect(block).toContain('@container quoridor-room (width < 23.5rem)');
  expect(block).toContain(
    'grid-template-rows: auto minmax(var(--ui-control-size-md), auto)'
  );
  const coords = block
    ?.split('& > [data-quoridor-coordinates]')[1]
    ?.split('}')[0];
  expect(coords).not.toContain('max-height: var(--ui-control-size-md)');
});
