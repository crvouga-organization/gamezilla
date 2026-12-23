import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import {
  AddOne,
  readTally,
  StartMatch,
} from '@pkgs/room-root-harness-ts/game-room';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import type {
  RoomFaultProfile,
  RoomNetSetArg,
} from '@pkgs/room-root-harness-ts/network';
import { connected, inSync } from '@pkgs/room-root-harness-ts/observations';
import {
  connect,
  crash,
  dispatch,
  restart,
  serverCrash,
  serverRestart,
} from '@pkgs/room-root-harness-ts/room-actions';
import { exampleSystem } from '@pkgs/room-root-harness-ts/system';
import { createConnectionFrames } from '../src/connection-frames';

const TWO_PHONES = {
  seed: 1,
  args: { clientCount: 2, mildFaults: false },
} as const;

const ONE_MESSAGE_TO_C1_LOST = {
  schedule: { rest: 'first', picks: [] },
  network: {
    rest: 'reliable',
    picks: [{ link: 'room:server>room:client:c1', nth: 3, deliveries: [] }],
  },
} as const;

const C0_COMES_BACK_SLOWLY = {
  schedule: { rest: 'first', picks: [] },
  network: {
    rest: 'reliable',
    picks: [
      { link: 'room:client:c0>room:server', nth: 1, deliveries: [30] },
      { link: 'room:server>room:client:c0', nth: 5, deliveries: [30] },
    ],
  },
} as const;

const WORST_PACKET_LINK: RoomFaultProfile = {
  latencyMeanMs: 40,
  latencyJitterMs: 40,
  dropProbability: 0,
  duplicateProbability: 0.6,
  reorderProbability: 1,
};

const LANE = 'phone';
const NOTICED_AND_REOPENED_MS = 60_000;
const JUST_BEFORE_THE_NEXT_ATTEMPT_MS = 3_960;

const setLink = defineAction<RoomHarness, [string, RoomNetSetArg]>({
  name: 'setLink',
  pool: false,
  act: (room, clientId, next) => {
    room.kit.net(clientId).set(next);
  },
});

function tallyShown(room: RoomHarness, clientId: string): number {
  return readTally(present(room.clients.get(clientId), clientId).snapshot());
}

function openConnections(room: RoomHarness, clientId: string): number {
  return room.kit.server.connectionIdsForActor(clientId, clientId).length;
}

const addOne = (clientId: string) => ({ clientId, payload: AddOne({}) });

test('a socket that lost one message delivers nothing after it', async () => {
  await using s = await exampleSystem.run({
    ...TWO_PHONES,
    decisions: ONE_MESSAGE_TO_C1_LOST,
  });
  for (let turn = 0; turn < 4; turn++) await s.apply(dispatch, addOne('c0'));
  await s.advanceTime(1_000);
  expect(await s.read(tallyShown, 'c0')).toBe(4);
  expect(await s.read(tallyShown, 'c1')).toBeLessThan(4);
  await s.apply(dispatch, addOne('c0'));
  await s.advanceTime(1_000);
  expect(await s.read(tallyShown, 'c1')).toBeLessThan(4);
});

test('both sides notice a silent socket, and the phone comes back in agreement', async () => {
  await using s = await exampleSystem.run(TWO_PHONES);
  await s.apply(setLink, 'c1', { toClient: 'hold' });
  await s.apply(dispatch, addOne('c0'));
  await s.advanceTime(27_000);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  await s.advanceTime(1_400);
  expect(await s.read(connected)).toEqual(['c0']);
  expect(await s.read(openConnections, 'c1')).toBe(0);
  await s.apply(setLink, 'c1', 'ok');
  await s.advanceTime(NOTICED_AND_REOPENED_MS);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  expect(await s.read(openConnections, 'c1')).toBe(1);
  expect(await s.read(tallyShown, 'c1')).toBe(1);
  expect(await s.read(inSync)).toBe(true);
});

test('late, repeated and overtaking packets leave two phones in agreement', async () => {
  await using s = await exampleSystem.run(TWO_PHONES);
  for (const clientId of ['c0', 'c1'])
    await s.apply(setLink, clientId, WORST_PACKET_LINK);
  for (let turn = 0; turn < 12; turn++)
    await s.apply(dispatch, addOne(turn % 2 === 0 ? 'c0' : 'c1'));
  await s.advanceTime(2_000);
  expect(await s.read(tallyShown, 'c0')).toBe(12);
  expect(await s.read(tallyShown, 'c1')).toBe(12);
  expect(await s.read(inSync)).toBe(true);
});

test('a phone cannot connect to a stopped server, and misses nothing once it is back', async () => {
  await using s = await exampleSystem.run(TWO_PHONES);
  await s.apply(dispatch, {
    clientId: 'c0',
    payload: StartMatch({ whiteMs: 60_000, blackMs: 60_000 }),
  });
  await s.apply(serverCrash);
  await s.apply(connect, 'c1');
  expect(await s.read(connected)).toEqual([]);
  await s.apply(serverRestart);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  expect(await s.read(inSync)).toBe(true);
});

test('a phone that comes back by itself while the server starts again is let in once', async () => {
  await using s = await exampleSystem.run({
    ...TWO_PHONES,
    decisions: C0_COMES_BACK_SLOWLY,
  });
  await s.apply(serverCrash);
  await s.apply(restart, 'c1');
  await s.advanceTime(JUST_BEFORE_THE_NEXT_ATTEMPT_MS);
  await s.apply(serverRestart);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  expect(await s.read(openConnections, 'c1')).toBe(1);
});

test('a phone reopened while the server is stopped misses nothing once it is back', async () => {
  await using s = await exampleSystem.run(TWO_PHONES);
  await s.apply(dispatch, {
    clientId: 'c0',
    payload: StartMatch({ whiteMs: 60_000, blackMs: 60_000 }),
  });
  await s.apply(crash, 'c1');
  await s.apply(serverCrash);
  await s.apply(restart, 'c1');
  expect(await s.read(connected)).toEqual([]);
  await s.apply(serverRestart);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  expect(await s.read(inSync)).toBe(true);
});

test('one connection hands over each frame once and in the order it was sent', () => {
  const frames = createConnectionFrames(() => 0);
  frames.open(LANE);
  const [first, second, third] = ['a', 'b', 'c'].map((payload) =>
    frames.send(LANE, payload)
  );
  expect(frames.receive(third)).toEqual([]);
  expect(frames.receive(first)).toEqual(['a']);
  expect(frames.receive(first)).toEqual([]);
  expect(frames.receive(second)).toEqual(['b', 'c']);
  expect(frames.undeliveredSince(LANE)).toBeNull();
});

test('a frame of a closed connection never reaches the next one', () => {
  const frames = createConnectionFrames(() => 7);
  frames.open(LANE);
  const old = frames.send(LANE, 'old');
  expect(frames.undeliveredSince(LANE)).toBe(7);
  frames.open(LANE);
  expect(frames.receive(old)).toEqual([]);
  expect(frames.receive(frames.send(LANE, 'new'))).toEqual(['new']);
});
