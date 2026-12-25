import { expect, test } from 'bun:test';
import {
  storedContextId,
  storedSpecAt,
  storedSpecKey,
  withStoredContextIds,
} from '@pkgs/conformance-server-ts/stored-contexts';

const ROOT = 'specs';

test('renamed contexts keep the id that was already stored', () => {
  expect(
    ['app-shell', 'db', 'play', 'pong', 'chess'].map(storedContextId)
  ).toEqual(['runtime', 'db-indexes', 'games', 'pong', 'chess']);
  expect(storedSpecKey('product/play/specs/access.dmn')).toBe(
    'games/access.dmn'
  );
  expect(
    withStoredContextIds(
      `examples/@libs/games-harness-ts/${ROOT}/play/a.feature`
    )
  ).toBe('examples/@libs/games-harness-ts/games/a.feature');
  expect(
    withStoredContextIds(
      'examples/@libs/pong-harness-ts/product/games/pong/specs/a.feature'
    )
  ).toBe('examples/@libs/pong-harness-ts/pong/a.feature');
  expect(storedSpecAt(`${ROOT}/app-shell/serving-people.feature`)).toEqual({
    context: 'runtime',
    file: 'serving-people.feature',
  });
  expect(storedSpecAt('docs/BDD.md')).toBeNull();
});
