import { expect, test } from 'bun:test';
import { packsComplete } from '@product/game-puzzle-client/use-puzzle-packs-library';

const PACK = {
  owner_id: 'bundled',
  kind: 'pack',
  status: 'published',
  published_revision_id: 'pack-r1',
  deleted_at: null,
} as const;

// regression: stored-packs-wait-for-the-server
test('packs count as stored only when each published one is here in full', () => {
  const second = { ...PACK, published_revision_id: 'pack-r2' };
  expect(packsComplete([PACK], [{ id: 'pack-r1' }])).toBe(true);
  expect(packsComplete([PACK, second], [{ id: 'pack-r1' }])).toBe(false);
  expect(packsComplete([], [{ id: 'pack-r1' }])).toBe(false);
  expect(
    packsComplete([{ ...PACK, owner_id: 'someone' }], [{ id: 'pack-r1' }])
  ).toBe(false);
});
