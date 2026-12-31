import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import {
  changeWhereItLives,
  marked,
  openSoloSpaceList,
  SOLO_SPACES_KEY,
} from '../src/solo-space-list';

const keptList = (kv: Kv) =>
  openSoloSpaceList({ kv, isMine: () => true, hear: () => undefined });
const started = () => ({ accountId: 'acct-1', title: null });

test('a full device still marks a share and a stop', async () => {
  const kv = new KvImplInMemory();
  const list = keptList(kv);
  const size = async () => JSON.stringify(await kv.get(SOLO_SPACES_KEY)).length;
  await list.save('space-a', started);
  const kept = await size();
  await list.save('space-a', marked({ sharing: true }));
  const shared = await size();
  await list.save('space-a', marked({ stopped: true }));
  expect(shared).toBeLessThan(kept);
  expect(await size()).toBeLessThan(shared);
});

test('a space stopped here while another stop waited for its share is not stopped on the server', async () => {
  const list = keptList(new KvImplInMemory());
  const asked: string[] = [];
  await list.save('space-b', started);
  await list.save('space-b', marked({ sharing: true }));
  await changeWhereItLives('space-b', {
    whileKept: list.whileKept,
    here: async () => {
      asked.push('here');
    },
    finishSharing: () =>
      list.save('space-b', marked({ sharing: undefined, stopped: true })),
    onServer: async () => {
      asked.push('server');
    },
  });
  expect(asked).toEqual(['here']);
});
