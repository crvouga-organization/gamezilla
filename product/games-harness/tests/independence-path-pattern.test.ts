import { expect, test } from 'bun:test';
import { posix, win32 } from 'node:path';
import { pathPattern } from './independence/path-pattern';

const REGISTRY = new RegExp(
  `${pathPattern('product/games-shared/src/game-plugins.ts')}$`
);
const GAME = new RegExp(pathPattern('/product/chess-shared/'));

// regression: isolation-filter-windows-separator
test.each([
  ['Windows', win32.join('C:\\repo', 'product')],
  ['POSIX', posix.join('/repo', 'product')],
])('the isolation filters match a %s source path', (_, libs) => {
  const os = libs.includes('\\') ? win32 : posix;
  expect(
    REGISTRY.test(os.join(product, 'games-shared', 'src', 'game-plugins.ts'))
  ).toBe(true);
  expect(GAME.test(os.join(product, 'chess-shared', 'src', 'a.ts'))).toBe(true);
  expect(GAME.test(os.join(product, 'chess-shared-tsx', 'a.ts'))).toBe(false);
});
