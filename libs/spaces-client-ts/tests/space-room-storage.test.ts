import { expect, test } from 'bun:test';
import { createSpaceRoomStorage } from '@libs/spaces-client-ts/space-room-storage';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';

test('a space opens its saved state when the device store is full', async () => {
  const kv = new KvImplInMemory({
    onFault: () =>
      new DOMException('The quota has been exceeded.', 'QuotaExceededError'),
  });
  const storage = await createSpaceRoomStorage(kv, 'friday', 'away:tab');
  expect(storage).toBeDefined();
});

test('a space opens when the device store holds a damaged record', async () => {
  const kv = new KvImplInMemory();
  kv.armFault(new Error('kv web get: JSON parse failed'));
  await expect(
    createSpaceRoomStorage(kv, 'friday', 'tab')
  ).resolves.toBeDefined();
});

test('a space without a viewing device never touches the store', async () => {
  const kv = new KvImplInMemory({ onFault: () => new Error('unreachable') });
  await expect(
    createSpaceRoomStorage(kv, 'friday', undefined)
  ).resolves.toBeDefined();
});
