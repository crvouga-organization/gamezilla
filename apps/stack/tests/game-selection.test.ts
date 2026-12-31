import { expect, test } from 'bun:test';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { gameArtifacts } from '../scripts/game-artifacts';
import {
  publishGameRelease,
  retainGameManifest,
} from '../scripts/publish-game-release';
import {
  compatibleChoices,
  readGameSelection,
  SELECTION,
} from '../src/game-selection';

const encoder = new TextEncoder();
const content = 'export const board=1';
const file = 'assets/board-12345678.js';
function manifest(ui = file, shared = 'assets/runtime-12345678.js') {
  function chunk(fileName: string, id: string) {
    return {
      type: 'chunk' as const,
      fileName,
      code: content,
      facadeModuleId: id,
      moduleIds: [id],
      imports: [shared],
    };
  }
  return gameArtifacts([
    chunk(
      'assets/loader-11111111.js',
      '/product/game-catalog/game-plugins-client/src/load-game-plugins-across-turns.ts'
    ),
    chunk(
      'assets/race-game-11111111.js',
      '/product/games/race/race-shared/src/race-game.ts'
    ),
    chunk(ui, '/product/games/race/race-client/src/race-game-client.tsx'),
  ]);
}

test('a retained UI can be selected and reverted independently of starts and incompatible hosts', async () => {
  const store = new ObjectStoreImplInMemory();
  const assets = new ObjectStoreImplInMemory();
  const old = manifest();
  const current = manifest('assets/board-22222222.js');
  const key = await retainGameManifest(
    store,
    encoder.encode(JSON.stringify(old))
  );
  const publish = (action: string, game = 'race') =>
    publishGameRelease(store, assets, { action, game, manifest: key });
  await publish('pause');
  await expect(publish('select-ui')).rejects.toThrow('Missing retained');
  await assets.put(
    file.slice(7),
    encoder.encode('different'),
    'text/javascript'
  );
  await expect(publish('select-ui')).rejects.toThrow('Wrong game module');
  await assets.put(file.slice(7), encoder.encode(content), 'text/javascript');
  await publish('select-ui');
  const { selection } = await readGameSelection(store);
  expect(selection.paused).toEqual(['race']);
  expect(compatibleChoices(current, selection).ui).toEqual(old.ui);
  expect(
    compatibleChoices(
      manifest('assets/board-33333333.js', 'assets/runtime-22222222.js'),
      selection
    ).ui
  ).toEqual([]);
  await publish('resume');
  expect((await readGameSelection(store)).selection).toEqual({
    paused: [],
    ui: old.ui,
  });
  await publish('bundled-ui');
  expect((await readGameSelection(store)).selection).toEqual({
    paused: [],
    ui: [],
  });
  await expect(publish('pause', '../other')).rejects.toThrow('Invalid game');
  expect(await store.listKeys('selections/')).toHaveLength(4);
});

test('a malformed or stale selection cannot silently replace a newer game decision', async () => {
  const store = new ObjectStoreImplInMemory();
  const publish = (game: string) =>
    publishGameRelease(store, store, { action: 'pause', game, manifest: '' });
  await publish('one');
  const { etag } = await readGameSelection(store);
  await publish('two');
  await expect(
    store.put(SELECTION, encoder.encode('{}'), 'application/json', etag)
  ).rejects.toThrow();
  expect((await readGameSelection(store)).selection.paused).toEqual([
    'one',
    'two',
  ]);
  await store.put(SELECTION, encoder.encode('{}'), 'application/json');
  await expect(publish('three')).rejects.toThrow('Invalid game selection');
});
