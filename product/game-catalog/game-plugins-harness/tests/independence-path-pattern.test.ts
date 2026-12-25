import { expect, test } from 'bun:test';
import { posix, win32 } from 'node:path';
import { pathPattern } from './independence/path-pattern';

const REGISTRY = new RegExp(
  `${pathPattern('product/game-catalog/game-plugins-shared/src/game-plugins.ts')}$`
);
const GAME = new RegExp(pathPattern('/product/games/sokoban/sokoban-shared/'));

// regression: isolation-filter-windows-separator
test.each([
  ['Windows', 'C:\\repo', win32],
  ['POSIX', '/repo', posix],
])('the isolation filters match a %s source path', (_, root, os) => {
  const at = (path: string) => os.join(root, ...path.split('/'));
  expect(
    REGISTRY.test(
      at('product/game-catalog/game-plugins-shared/src/game-plugins.ts')
    )
  ).toBe(true);
  const game = at('product/games/sokoban/sokoban-shared');
  expect(GAME.test(os.join(game, 'src', 'a.ts'))).toBe(true);
  expect(GAME.test(os.join(`${game}x`, 'a.ts'))).toBe(false);
});
