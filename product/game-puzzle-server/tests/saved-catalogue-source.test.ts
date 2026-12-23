import { expect, test } from 'bun:test';
import {
  catalogueSourcePartKey,
  savedCatalogueSourceKey,
} from '@product/game-puzzle-catalogue-shared/catalogue-load';
import { SavedCatalogueSourceStore } from '@product/game-puzzle-server/saved-catalogue-source';
import { writeUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { pileSource } from './pile-catalogue-game';

test('an incomplete file is not published and a completed file can be reused by another environment', async () => {
  const objects = new ObjectStoreImplInMemory();
  const first = new SavedCatalogueSourceStore(objects, pileSource);
  const other = new SavedCatalogueSourceStore(objects, pileSource);
  const source = { id: 'pile-first', filename: 'pile.csv.zst', chunks: 2 };
  const part = (n: number) =>
    catalogueSourcePartKey(pileSource.key, source.id, n);
  expect(await other.read()).toBeNull();
  await writeUtf8(objects, part(0), 'first CSV part');
  await expect(first.save(source)).rejects.toThrow(
    'The pile file upload is incomplete'
  );
  expect(await objects.head(savedCatalogueSourceKey(pileSource.key))).toBe(
    false
  );
  await writeUtf8(objects, part(1), 'second CSV part');
  expect(await first.save(source)).toEqual(source);
  expect(await other.read()).toEqual(source);
  const later = { id: 'pile-later', filename: 'other.csv', chunks: 1 };
  expect(await other.save(later)).toEqual(source);
  expect(await first.read()).toEqual(source);
  expect(await objects.head(part(0))).toBe(true);
});

test('the saved file keeps the storage it had when chess was the only source', () => {
  expect(savedCatalogueSourceKey('lichess')).toBe(
    'shared/chess/lichess/source.json'
  );
  expect(catalogueSourcePartKey('lichess', 'abc', 3)).toBe(
    'shared/chess/lichess/abc/3.csv'
  );
});
