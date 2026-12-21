import { describe, expect, test } from 'bun:test';
import { createEmptyNotebook } from '@pkgs/harness-console-client-ts/notebook-doc';
import { createNotebookStore } from '@pkgs/harness-console-client-ts/notebook-store';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';

describe('notebook-store', () => {
  test('load save clear', async () => {
    const store = createNotebookStore(new ObjectStoreImplInMemory());
    expect(await store.load('alice')).toBeNull();
    const doc = createEmptyNotebook({
      nodeId: 'alice',
      cellId: 'c1',
      starterSql: 'SELECT 1',
    });
    await store.save(doc);
    expect(await store.load('alice')).toEqual(doc);
    await store.clear('alice');
    expect(await store.load('alice')).toBeNull();
  });
});

test('a delayed starter write cannot overwrite a later edit after reopening', async () => {
  const storage = new ObjectStoreImplInMemory();
  const first = createNotebookStore(storage);
  const second = createNotebookStore(storage);
  const starter = createEmptyNotebook({
    nodeId: 'one',
    cellId: 'id',
    starterSql: 'select 1',
  });
  const edit = createEmptyNotebook({
    nodeId: 'one',
    cellId: 'id',
    starterSql: 'select 2',
  });
  const release = Promise.withResolvers<undefined>();
  const entered = Promise.withResolvers<undefined>();
  const put = storage.put.bind(storage);
  let writes = 0;
  storage.put = async (...args) => {
    if (++writes === 1) {
      entered.resolve(undefined);
      await release.promise;
    }
    await put(...args);
  };
  const initial = first.save(starter);
  await entered.promise;
  const loaded = second.load('one');
  const later = second.save(edit);
  await second.save(
    createEmptyNotebook({ nodeId: 'two', cellId: 'id', starterSql: 'select 3' })
  );
  release.resolve(undefined);
  await Promise.all([initial, later]);
  expect(await second.load('one')).toEqual(edit);
  expect(await loaded).toEqual(starter);
});
