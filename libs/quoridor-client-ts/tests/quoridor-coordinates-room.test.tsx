import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';

const board = join(
  dirname(
    Bun.resolveSync('@pkgs/quoridor-board-client-ts/position', import.meta.dir)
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
