import { expect, test } from 'bun:test';
import { SpaceDeviceControlAttr } from '@libs/spaces-device-shared-ts/space-device-state';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { MatchSimulationControl } from '../src/simulation-match-control';
import { liveSessionRoom } from './reference-live-session-room';

const proof = { spaceId: 'home', clientId: 'alice', token: 'initial:alice' };
const source = {
  ...SpaceMembersRoomAttr.hostMemberId('alice'),
  ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-12-10' } }),
  ...SpaceDeviceControlAttr.controls({ alice: proof }),
  ...SpaceDeviceControlAttr.roster([{ id: 'alice', clientId: 'alice' }]),
};

function controlRig(readRoom?: () => Promise<RoomState>) {
  const time = createHarnessClock();
  const queued: (() => void)[] = [];
  let resets = 0;
  const control = new MatchSimulationControl(
    {
      ...time,
      ...(readRoom ? { readRoom } : {}),
      enqueue: (work) => queued.push(work),
      saveLiveState: () => Promise.resolve(true),
      commitCommand: () => Promise.resolve(undefined),
      broadcast: () => undefined,
      onError: (error) => {
        throw error;
      },
    },
    () => {
      resets += 1;
    }
  );
  return {
    ...time,
    control,
    resets: () => resets,
    flush: async () => {
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      for (const work of queued.splice(0)) work();
    },
  };
}

test('source read failure rejects input and releases an already held controller', async () => {
  let failed = false;
  const rig = controlRig(() =>
    failed
      ? Promise.reject(new Error('source offline'))
      : Promise.resolve(source)
  );
  try {
    expect(await rig.control.accept('alice', proof)).toBe(true);
    failed = true;
    rig.clock.advance(250);
    await rig.flush();
    expect(rig.resets()).toBe(1);
    expect(await rig.control.accept('alice', proof)).toBe(false);
    expect(rig.resets()).toBe(1);
  } finally {
    rig.control.dispose();
  }
});

test('slow source reads coalesce, do not queue tick work, and cannot reset after disposal', async () => {
  let reads = 0;
  let finish: (state: RoomState) => void = () => undefined;
  const rig = controlRig(async () => {
    reads += 1;
    return reads === 1
      ? Promise.resolve(source)
      : new Promise((resolve) => {
          finish = resolve;
        });
  });
  expect(await rig.control.accept('alice', proof)).toBe(true);
  rig.clock.advance(250);
  rig.clock.advance(1000);
  expect(reads).toBe(2);
  rig.control.dispose();
  finish({});
  await rig.flush();
  rig.clock.advance(1000);
  expect(reads).toBe(2);
  expect(rig.resets()).toBe(0);
});

test('an older failed refresh cannot undo a fresh admission for the same controller', async () => {
  const delayed = Promise.withResolvers<RoomState>();
  let reads = 0;
  const rig = controlRig(() =>
    ++reads === 2 ? delayed.promise : Promise.resolve(source)
  );
  try {
    expect(await rig.control.accept('alice', proof)).toBe(true);
    rig.clock.advance(250);
    expect(reads).toBe(2);
    expect(await rig.control.accept('alice', proof)).toBe(true);
    delayed.reject(new Error('stale partition failure'));
    await rig.flush();
    expect(rig.resets()).toBe(0);
    rig.clock.advance(250);
    await rig.flush();
    expect(reads).toBe(4);
  } finally {
    rig.control.dispose();
  }
});

test('a hung admission releases the room queue and a late success cannot reclaim the seat', async () => {
  const delayed = Promise.withResolvers<RoomState>();
  const rig = controlRig(() => delayed.promise);
  const outcomes: boolean[] = [];
  try {
    const admission = rig.control
      .accept('alice', proof)
      .then((valid) => outcomes.push(valid));
    rig.clock.advance(250);
    await rig.flush();
    expect(outcomes).toEqual([false]);
    delayed.resolve(source);
    await admission;
    await rig.flush();
    expect(rig.clock.nextDueAt()).toBeNull();
    expect(rig.resets()).toBe(0);
  } finally {
    delayed.resolve(source);
    rig.control.dispose();
  }
});

test('disposing a match cancels an outstanding admission immediately and releases its timer', async () => {
  const delayed = Promise.withResolvers<RoomState>();
  const rig = controlRig(() => delayed.promise);
  const admission = rig.control.accept('alice', proof);
  expect(rig.clock.pendingOneShotCount()).toBe(1);
  rig.control.dispose();
  expect(rig.clock.nextDueAt()).toBeNull();
  expect(await admission).toBe(false);
  delayed.resolve(source);
  await rig.flush();
  expect(rig.resets()).toBe(0);
  expect(rig.clock.nextDueAt()).toBeNull();
});

test('persisted space state without host metadata learns its host only from trusted host admission', async () => {
  const before = await liveSessionRoom();
  const storage = before.storage;
  expect(
    SpaceMembersRoomAttr.hostMemberId.from(before.server.getCommittedState())
  ).toBeNull();
  before.dispose();
  const restored = await liveSessionRoom(false, undefined, false, {
    storage,
    at: 0,
  });
  try {
    await restored.connect('bob');
    expect(
      SpaceMembersRoomAttr.hostMemberId.from(
        restored.server.getCommittedState()
      )
    ).toBeNull();
    await restored.connect('alice');
    expect(
      SpaceMembersRoomAttr.hostMemberId.from(
        restored.server.getCommittedState()
      )
    ).toBe('alice');
  } finally {
    restored.dispose();
  }
});

test('a room without a source reader rejects control without scheduling refreshes', async () => {
  const rig = controlRig();
  try {
    expect(await rig.control.accept('alice', proof)).toBe(false);
    expect(rig.clock.nextDueAt()).toBeNull();
    expect(rig.resets()).toBe(0);
  } finally {
    rig.control.dispose();
  }
});
