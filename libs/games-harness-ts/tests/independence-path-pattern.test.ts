import { expect, test } from 'bun:test';
import { posix, win32 } from 'node:path';
import { pathPattern } from './independence/path-pattern';

const REGISTRY = new RegExp(
  `${pathPattern('libs/games-shared-ts/src/game-plugins.ts')}$`
);
const GAME = new RegExp(pathPattern('/libs/sokoban-shared-ts/'));

// regression: isolation-filter-windows-separator
test.each([
  ['Windows', 'C:\\repo', win32],
  ['POSIX', '/repo', posix],
])('the isolation filters match a %s source path', (_, root, os) => {
  const at = (path: string) => os.join(root, ...path.split('/'));
  expect(REGISTRY.test(at('libs/games-shared-ts/src/game-plugins.ts'))).toBe(
    true
  );
  const game = at('libs/sokoban-shared-ts');
  expect(GAME.test(os.join(game, 'src', 'a.ts'))).toBe(true);
  expect(GAME.test(os.join(`${game}x`, 'a.ts'))).toBe(false);
});
