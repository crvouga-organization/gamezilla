import { expect, test } from 'bun:test';
import {
  storedContextId,
  storedSpecAt,
  storedSpecKey,
  withStoredContextIds,
} from '@platform/conformance-server/stored-contexts';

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
      `examples/@product/game-plugins-harness/${ROOT}/play/a.feature`
    )
  ).toBe('examples/@product/game-plugins-harness/games/a.feature');
  expect(
    withStoredContextIds(
      'examples/@product/pong-harness/product/games/pong/specs/a.feature'
    )
  ).toBe('examples/@product/pong-harness/pong/a.feature');
  expect(storedSpecAt(`${ROOT}/app-shell/serving-people.feature`)).toEqual({
    context: 'runtime',
    file: 'serving-people.feature',
  });
  expect(storedSpecAt('docs/BDD.md')).toBeNull();
});
