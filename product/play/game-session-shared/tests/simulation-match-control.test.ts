import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { RoomState } from '@platform/room-shared/types';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { MATCH_SEAT_CONTROLS_KEY } from '@product/game-matchmaking-shared/simulation-execution';
import { SubmitSimulationInput } from '@product/game-simulation-shared/simulation-messages';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { MatchSimulationControl } from '../src/simulation-match-control';
import { SubmitMatchSimulationInput } from '../src/simulation-match-input';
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
      saveLiveState: async () => true,
      commitCommand: async () => undefined,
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
  const rig = controlRig(async () => {
    if (failed) throw new Error('source offline');
    return source;
  });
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
  const rig = controlRig(() => {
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
  const rig = controlRig(async () =>
    ++reads === 2 ? delayed.promise : source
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

test('standalone MatchSimulationControl validates in memory with zero readRoom/timer and resets immediately on stateChanged', async () => {
  let reads = 0;
  const rig = controlRig(async () => {
    reads += 1;
    return source;
  });
  const tokenHash = await hashControlToken('tok-1');
  const nextHash = await hashControlToken('tok-2');
  const standaloneProof = { clientId: 'alice-tab1', token: 'tok-1' };
  const sampleInput = SubmitSimulationInput({
    version: 1,
    epoch: 'e1',
    playerId: 'white',
    sequence: 1,
    tick: 1,
    value: 1,
  });
  try {
    expect(
      SubmitMatchSimulationInput.is(
        SubmitMatchSimulationInput({ ...standaloneProof, input: sampleInput })
      )
    ).toBe(true);
    expect(
      SubmitMatchSimulationInput.is({
        type: SubmitMatchSimulationInput.type,
        payload: { spaceId: '', ...standaloneProof, input: sampleInput },
      })
    ).toBe(false);
    rig.control.stateChanged({
      [MATCH_SEAT_CONTROLS_KEY]: {
        alice: { clientId: 'alice-tab1', tokenHash, epoch: 1 },
      },
    });
    // Rejects tokenHash replay and spoofed clientId.
    expect(
      await rig.control.accept('alice', {
        clientId: 'alice-tab1',
        token: tokenHash,
      })
    ).toBe(false);
    expect(
      await rig.control.accept('alice', {
        clientId: 'alice-other',
        token: 'tok-1',
      })
    ).toBe(false);
    expect(await rig.control.accept('alice', standaloneProof)).toBe(true);
    expect(reads).toBe(0);
    expect(rig.clock.nextDueAt()).toBeNull();
    // Superseded seat control immediately evicts and resets without waiting for any timer.
    rig.control.stateChanged({
      [MATCH_SEAT_CONTROLS_KEY]: {
        alice: { clientId: 'alice-tab2', tokenHash: nextHash, epoch: 2 },
      },
    });
    expect(rig.resets()).toBe(1);
    expect(await rig.control.accept('alice', standaloneProof)).toBe(false);
    expect(reads).toBe(0);
    expect(rig.clock.nextDueAt()).toBeNull();
  } finally {
    rig.control.dispose();
  }
});
