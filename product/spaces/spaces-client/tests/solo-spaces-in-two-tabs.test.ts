import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import {
  createLocalSoloSpaces,
  type LocalSoloSpaces,
} from '@product/spaces-client/local-solo-spaces';
import {
  changeWhereItLives,
  marked,
  openSoloSpaceList,
  SOLO_SPACES_KEY,
} from '@product/spaces-client/solo-space-list';
import { createRoot, createSignal, flush } from 'solid-js';
import {
  countedGated,
  fakeMutationClient,
  spyTransport,
  withRoot,
} from './solo-space-doubles';

function heldMutations(): {
  readonly client: MutationClient;
  readonly calls: { readonly name: string; readonly args: unknown }[];
  readonly answer: () => void;
} {
  const { client, calls } = fakeMutationClient();
  const held = Promise.withResolvers<void>();
  return {
    calls,
    answer: held.resolve,
    client: {
      ...client,
      mutate: async (mutation, args) => {
        const result = await client.mutate(mutation, args);
        await held.promise;
        return result;
      },
    },
  };
}

const twoTabs = (
  use: (one: LocalSoloSpaces, two: LocalSoloSpaces, kv: Kv) => Promise<void>
): Promise<void> =>
  withRoot(async () => {
    const kv = new KvImplInMemory();
    const [accountId] = createSignal<string | null>('acct-1');
    const one = createLocalSoloSpaces(kv, accountId);
    const two = createLocalSoloSpaces(kv, accountId);
    await Promise.all([one.whenReady(), two.whenReady()]);
    await use(one, two, kv);
  });

// regression: a-second-tab-erased-the-spaces-of-the-first
test('spaces started in two tabs are both kept', () =>
  twoTabs(async (one, two, kv) => {
    await one.register('space-one', 'acct-1');
    await two.register('space-two', 'acct-1');
    const [accountId] = createSignal<string | null>('acct-1');
    const later = createRoot(() => createLocalSoloSpaces(kv, accountId));
    await later.whenReady();
    flush();
    expect(later.isLocal('space-one')).toBe(true);
    expect(later.isLocal('space-two')).toBe(true);
  }));

// regression: a-space-counted-as-kept-although-saving-it-failed
test('a space that could not be saved is not kept here', () =>
  withRoot(async () => {
    const kv = new KvImplInMemory();
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(kv, accountId);
    await store.whenReady();
    kv.armFault(new Error('the device is full'));
    await expect(store.register('space-a', 'acct-1')).rejects.toThrow('full');
    flush();
    expect(store.isLocal('space-a')).toBe(false);
  }));

// regression: a-space-stopped-while-it-was-shared-kept-running
test('stopping in another tab waits for a share and then leaves the space to the server', () =>
  twoTabs(async (one, two) => {
    await one.register('space-a', 'acct-1');
    const { client, calls, answer } = heldMutations();
    const sharing = one.promote('space-a', {
      mutationClient: client,
      admissions: null,
    });
    const work: string[] = [];
    const stopping = two.whileKept('space-a', async () => {
      work.push('stopped only here');
    });
    answer();
    await sharing;
    expect(await stopping).toBe(false);
    expect(work).toEqual([]);
    expect(calls.map(({ name }) => name)).toEqual(['startSpace']);
  }));

// regression: a-new-name-was-lost-while-the-space-was-shared
test('a name given before a share goes along and one given during it is left to the server', () =>
  twoTabs(async (one, two) => {
    await one.register('space-a', 'acct-1');
    expect(
      await two.whileKept('space-a', () => two.setTitle('space-a', 'Before'))
    ).toBe(true);
    const { client, calls, answer } = heldMutations();
    const sharing = one.promote('space-a', {
      mutationClient: client,
      admissions: null,
    });
    const renaming = two.whileKept('space-a', () =>
      two.setTitle('space-a', 'During')
    );
    answer();
    await sharing;
    expect(await renaming).toBe(false);
    expect(calls.at(-1)?.args).toEqual({ spaceId: 'space-a', title: 'Before' });
  }));

test('a share that was interrupted is finished before anything else', () =>
  twoTabs(async (one, two) => {
    await one.register('space-a', 'acct-1');
    void one.promote('space-a', {
      mutationClient: heldMutations().client,
      admissions: null,
    });
    await two.whenReady();
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    flush();
    expect(one.isSharing('space-a')).toBe(true);
    expect(one.isActiveLocal('space-a')).toBe(true);
  }));

// regression: a-closed-screen-kept-hearing-the-room
test('who stopped listening hears nothing once the room is open', () =>
  withRoot(async () => {
    const [accountId] = createSignal<string | null>('acct-1');
    const store = createLocalSoloSpaces(new KvImplInMemory(), accountId);
    const inner = spyTransport();
    const { gated } = countedGated(store, 'server-space', inner);
    const heard: unknown[] = [];
    const stop = gated.subscribe((raw) => heard.push(raw));
    await gated.connect();
    inner.emit('while listening');
    stop();
    inner.emit('afterwards');
    expect(heard).toEqual(['while listening']);
  }));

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
