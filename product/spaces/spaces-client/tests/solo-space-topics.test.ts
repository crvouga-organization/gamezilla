import { expect, test } from 'bun:test';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { planTopics } from '@platform/sync-engine-client/attach-push-held-rows';
import { createMembershipChannels } from '@product/app-env-client/create-client-pubsub';
import { createDeviceOnlyTopics } from '@product/app-env-client/sync-engine-pool';
import {
  canSubscribeToTopic,
  defaultEntryChannel,
} from '@product/app-module-shared/sync';
import { createLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { createSpaceAdmissionsInFlight } from '@product/spaces-client/space-admissions-in-flight';
import { mySpaces } from '@product/spaces-shared/my-spaces-query';
import { fakeMutationClient, withRoot } from './solo-space-doubles';

const HELD = new Map([
  [
    'spaces',
    [
      'room:solo',
      'room:linked',
      'room:remote',
      'room:unknown',
      'room:other',
      'room:solo:visitors',
      'user:bob',
      'public:games',
      'system:puzzles',
    ],
  ],
]);

function liveSpaces(kv: KvImplInMemory, actor = () => 'alice') {
  const deviceOnlyTopics = createDeviceOnlyTopics();
  const spaces = createLocalSoloSpaces(kv, actor, deviceOnlyTopics.replace);
  const channels = createMembershipChannels({
    auth: {
      getAccountId: actor,
      getDeviceId: () => 'phone',
      getSessionToken: () => null,
    },
    userId: 'alice',
    canSubscribe: canSubscribeToTopic,
    deviceOnlyTopics,
  });
  const topics = () => {
    const plan = planTopics(
      { queryRegistry: { mySpaces }, defaultEntryChannel, ...channels },
      [{ name: 'mySpaces', params: {}, scope: 'mine' }],
      channels.getChannelsCtx(),
      HELD
    );
    return [...plan.desired.keys()];
  };
  return { spaces, topics, bind: channels.onBindTopicRefresh };
}

test('only this account’s exact device-only room drops out of the live plan after reopening', async () => {
  const kv = new KvImplInMemory();
  await withRoot(async () => {
    const original = createLocalSoloSpaces(kv, () => 'alice');
    await original.register('solo', 'alice');
    await original.register('other', 'bob');
  });
  await withRoot(async () => {
    let actor = 'alice';
    const live = liveSpaces(kv, () => actor);
    expect(live.topics()).toContain('room:solo');
    await live.spaces.whenReady();
    expect(live.topics()).toEqual([
      'user:alice',
      'room:linked',
      'room:remote',
      'room:unknown',
      'room:other',
      'room:solo:visitors',
      'public:games',
      'system:puzzles',
    ]);
    actor = 'bob';
    expect(live.topics()).toContain('room:solo');
    expect(live.topics()).not.toContain('room:other');
    expect(live.topics()).toContain('user:bob');
    expect(live.topics()).not.toContain('user:alice');
  });
});

test('sharing the current room refreshes the active link once, only after admission', () =>
  withRoot(async () => {
    const { spaces, topics, bind } = liveSpaces(new KvImplInMemory());
    await spaces.register('solo', 'alice');
    const old: string[][] = [];
    const current: string[][] = [];
    bind(() => old.push(topics()));
    bind(() => current.push(topics()));
    await spaces.setTitle('solo', 'Friday');
    const deps = {
      mutationClient: fakeMutationClient().client,
      admissions: createSpaceAdmissionsInFlight(),
    };
    await expect(
      spaces.promote('solo', { ...deps, confirmStart: async () => 'rejected' })
    ).rejects.toThrow('Sharing the space was refused');
    expect(topics()).not.toContain('room:solo');
    await spaces.promote('solo', {
      ...deps,
      confirmStart: async () => {
        expect(current).toEqual([]);
        expect(topics()).not.toContain('room:solo');
        return 'confirmed';
      },
    });
    expect(old).toEqual([]);
    expect(current).toEqual([topics()]);
    expect(topics()).toContain('room:solo');
  }));

test('an unreadable solo list or a failed local save cannot hide a live room', () =>
  withRoot(async () => {
    const kv = new KvImplInMemory();
    kv.armFault(new Error('unavailable'));
    const { spaces, topics } = liveSpaces(kv);
    await spaces.whenReady();
    expect(topics()).toContain('room:solo');
    kv.armFault(new Error('full'));
    await expect(spaces.register('solo', 'alice')).rejects.toThrow('full');
    expect(topics()).toContain('room:solo');
  }));

test('a share in a second tab restores the same room on the first tab’s current link', () =>
  withRoot(async () => {
    const listeners = new Set<() => void>();
    const kv = Object.assign(new KvImplInMemory(), {
      onChangeElsewhere: (_key: string, hear: () => void) => {
        listeners.add(hear);
        return () => listeners.delete(hear);
      },
    });
    const here = liveSpaces(kv);
    const there = createLocalSoloSpaces(kv, () => 'alice');
    await here.spaces.register('solo', 'alice');
    const refreshed = Promise.withResolvers<string[]>();
    here.bind(() => refreshed.resolve(here.topics()));
    await there.promote('solo', {
      mutationClient: fakeMutationClient().client,
      admissions: null,
    });
    expect(here.topics()).not.toContain('room:solo');
    for (const hear of listeners) hear();
    expect(await refreshed.promise).toContain('room:solo');
  }));

test('a closed solo list cannot keep a room hidden from the next session', async () => {
  let current: string[] = [];
  await withRoot(async () => {
    const live = liveSpaces(new KvImplInMemory());
    live.bind(() => {
      current = live.topics();
    });
    await live.spaces.register('solo', 'alice');
    expect(current).toContain('user:alice');
    expect(current).not.toContain('room:solo');
  });
  expect(current).toContain('room:solo');
});
