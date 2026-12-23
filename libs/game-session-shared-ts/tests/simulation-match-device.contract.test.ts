import { expect, test } from 'bun:test';
import { SubmitSimulationInput } from '@libs/game-simulation-shared-ts/simulation-messages';
import { SpaceDeviceControlAttr } from '@libs/spaces-device-shared-ts/space-device-state';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { InMemoryRoomStorage } from '@pkgs/room-adapter-memory-shared-ts/room-storage';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import { SubmitMatchSimulationInput } from '../src/simulation-match-input';
import { heldCodec, heldGame } from './reference-held-simulation';
import { liveSessionRoom } from './reference-live-session-room';
import { requestState } from './reference-simulation-room';

type Rig = Awaited<ReturnType<typeof liveSessionRoom>>;
type Client = Awaited<ReturnType<Rig['connect']>>;
async function input(
  client: Client,
  sequence: number,
  tickOffset = 1,
  value = 3
) {
  const snapshot = await requestState(client);
  return SubmitSimulationInput({
    version: 1,
    epoch: snapshot.epoch,
    playerId: 'white',
    sequence,
    tick: snapshot.tick + tickOffset,
    value,
  });
}
function transfer(rig: Rig) {
  const state = rig.sourceStates.get('space:alice') ?? {};
  rig.sourceStates.set('space:alice', {
    ...state,
    ...SpaceDeviceControlAttr.controls({
      alice: { clientId: 'phone', token: 'takeover' },
    }),
    ...SpaceDeviceControlAttr.roster([
      { id: 'alice', clientId: 'alice' },
      { id: 'alice', clientId: 'phone' },
    ]),
  });
}
async function devices() {
  const rig = await liveSessionRoom(false, heldGame, true);
  const old = await rig.connect('alice');
  const phone = await rig.connect('alice', undefined, 'phone');
  await rig.connect('bob');
  return { rig, old, phone };
}

test('a partitioned source space releases held motion and fences delayed controls across recovery', async () => {
  const blocked = Promise.withResolvers<RoomState>();
  let partitioned = false;
  let heldReads = 0;
  const rig = await liveSessionRoom(false, heldGame, true, {
    storage: new InMemoryRoomStorage(),
    at: 0,
    readSource: (topic, states) =>
      new Promise((resolve) => {
        if (partitioned && topic === 'space:alice') {
          heldReads++;
          resolve(blocked.promise);
          return;
        }
        resolve(states.get(topic) ?? {});
      }),
  });
  try {
    const alice = await rig.connect('alice');
    const bob = await rig.connect('bob');
    alice.live.send(await input(alice, 1));
    await rig.settle();
    await rig.advance(1);
    const stale = await input(alice, 2, 1, 99);
    expect(heldCodec.decode((await requestState(bob)).state)?.held).toBe(3);
    partitioned = true;
    await rig.advance(31);
    const stopped = await requestState(bob);
    expect(heldReads).toBe(1);
    expect(heldCodec.decode(stopped.state)?.held).toBe(0);
    expect(stopped.epoch).not.toBe(stale.payload.epoch);
    await rig.advance(40);
    expect((await requestState(bob)).state).toBe(stopped.state);
    expect(heldReads).toBe(1);
    partitioned = false;
    alice.live.send(stale);
    await rig.settle();
    expect(alice.status.read().lastError).toMatchObject({
      reason: 'this input belongs to an earlier game',
    });
    alice.live.send(await input(alice, 2, 1, 7));
    await rig.settle();
    await rig.advance(1);
    blocked.resolve({});
    await rig.advance(3);
    const resumed = await requestState(bob);
    expect(resumed.epoch).toBe(stopped.epoch);
    expect(heldCodec.decode(resumed.state)?.held).toBe(7);
    expect(resumed.acknowledged).toEqual({ white: 2 });
    expect(rig.errors).toHaveLength(1);
  } finally {
    blocked.resolve({});
    rig.dispose();
  }
  expect(rig.clock.pendingOneShotCount()).toBe(0);
});

test('matched arrival rejects captured old proof, resets queued inputs, accepts current controller and serves followers', async () => {
  const { rig, old, phone } = await devices();
  try {
    old.live.send(await input(old, 1, 20));
    await rig.settle();
    const delayed = SubmitMatchSimulationInput({
      spaceId: 'alice',
      clientId: 'alice',
      token: 'initial:alice',
      input: await input(old, 2),
    });
    transfer(rig);
    old.live.send(delayed);
    await rig.settle();
    const lastError = old.status.read().lastError;
    expect(
      lastError !== null &&
        typeof lastError === 'object' &&
        'reason' in lastError &&
        typeof lastError.reason === 'string' &&
        lastError.reason.includes('source space')
    ).toBe(true);
    const current = await requestState(phone);
    expect(current.epoch).not.toBe(delayed.payload.input.payload.epoch);
    phone.live.send(await input(phone, 1));
    await rig.settle();
    await rig.advance(1);
    expect(heldCodec.decode((await requestState(old)).state)?.held).toBe(3);
    expect((await requestState(old)).acknowledged).toEqual({ white: 1 });
    old.live.send(
      SubmitMatchSimulationInput({
        spaceId: 'alice',
        clientId: 'phone',
        token: 'takeover',
        input: await input(old, 2, 1, 99),
      })
    );
    await rig.settle();
    await rig.advance(20);
    expect(heldCodec.decode((await requestState(old)).state)?.held).toBe(3);
    const follower = await rig.connect('eve');
    expect((await requestState(follower)).state).toBe(
      (await requestState(phone)).state
    );
    expect(rig.errors).toHaveLength(2);
  } finally {
    rig.dispose();
  }
});

test('silent takeover clears held input by the 250ms refresh plus read latency without waiting for another packet', async () => {
  const { rig, old, phone } = await devices();
  try {
    old.live.send(await input(old, 1));
    await rig.settle();
    await rig.advance(1);
    const before = await requestState(phone);
    expect(heldCodec.decode(before.state)?.held).toBe(3);
    transfer(rig);
    await rig.advance(16);
    const reset = await requestState(phone);
    expect(reset.epoch).not.toBe(before.epoch);
    expect(heldCodec.decode(reset.state)?.held).toBe(0);
    const distance = heldCodec.decode(reset.state)?.distance;
    await rig.advance(10);
    expect(heldCodec.decode((await requestState(old)).state)?.distance).toBe(
      distance
    );
    expect(rig.errors).toEqual([]);
  } finally {
    rig.dispose();
  }
  expect(rig.clock.pendingOneShotCount()).toBe(0);
});

test('guest-space ownership, missing membership and absent viewing roster never authorize matched inputs', async () => {
  const { rig, old } = await devices();
  try {
    const state = rig.sourceStates.get('space:alice') ?? {};
    for (const invalid of [
      { ...state, ...SpaceMembersRoomAttr.hostMemberId('someone-else') },
      { ...state, ...SpaceMembersRoomAttr.seats({}) },
      { ...state, ...SpaceDeviceControlAttr.roster([]) },
    ]) {
      rig.sourceStates.set('space:alice', invalid);
      old.live.send(await input(old, 1));
      await rig.settle();
    }
    await rig.advance(1);
    expect((await requestState(old)).acknowledged).toEqual({});
    expect(rig.errors).toHaveLength(3);
  } finally {
    rig.dispose();
  }
});
