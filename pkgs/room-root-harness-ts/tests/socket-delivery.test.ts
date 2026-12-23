import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { executionDigest } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import {
  readReplay,
  replayScenario,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import {
  AddOne,
  readTally,
  StartMatch,
} from '@pkgs/room-root-harness-ts/game-room';
import type { RoomHarness } from '@pkgs/room-root-harness-ts/harness';
import type { RoomFaultProfile } from '@pkgs/room-root-harness-ts/network';
import { connected, inSync } from '@pkgs/room-root-harness-ts/observations';
import {
  connect,
  crash,
  dispatch,
  restart,
  serverCrash,
  serverRestart,
  setNet,
} from '@pkgs/room-root-harness-ts/room-actions';
import { ROOM_TARGET } from '@pkgs/room-root-harness-ts/system';
import { createConnectionFrames } from '../src/connection-frames';

import { TWO_PHONES } from './two-phones';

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

function tallyShown(room: RoomHarness, clientId: string): number {
  return readTally(present(room.clients.get(clientId), clientId).snapshot());
}

function openConnections(room: RoomHarness, clientId: string): number {
  return room.kit.server.connectionIdsForActor(clientId, clientId).length;
}

const addOne = (clientId: string) => ({ clientId, payload: AddOne({}) });

test('a socket that lost one message delivers nothing after it', async () => {
  await using s = await ROOM_TARGET.open({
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
  const outcome = await s.finish();
  expect(outcome.failure).toBeNull();
  expect(outcome.decisions.network).toEqual(
    ONE_MESSAGE_TO_C1_LOST.network.picks
  );
  const { scenario } = readReplay(JSON.parse(JSON.stringify(outcome.scenario)));
  const replay = await replayScenario(ROOM_TARGET, scenario, null);
  expect(executionDigest(replay)).toBe(executionDigest(outcome));
  expect(replay.decisions).toEqual(outcome.decisions);
});

test('both sides notice a silent socket, and the phone comes back in agreement', async () => {
  await using s = await ROOM_TARGET.open(TWO_PHONES);
  await s.apply(setNet, { clientId: 'c1', next: { toClient: 'hold' } });
  await s.apply(dispatch, addOne('c0'));
  await s.advanceTime(27_000);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  await s.advanceTime(1_400);
  expect(await s.read(connected)).toEqual(['c0']);
  expect(await s.read(openConnections, 'c1')).toBe(0);
  await s.apply(setNet, { clientId: 'c1', next: 'ok' });
  await s.advanceTime(NOTICED_AND_REOPENED_MS);
  expect(await s.read(connected)).toEqual(['c0', 'c1']);
  expect(await s.read(openConnections, 'c1')).toBe(1);
  expect(await s.read(tallyShown, 'c1')).toBe(1);
  expect(await s.read(inSync)).toBe(true);
});

test('late, repeated and overtaking packets leave two phones in agreement', async () => {
  await using s = await ROOM_TARGET.open(TWO_PHONES);
  for (const clientId of ['c0', 'c1'])
    await s.apply(setNet, { clientId: clientId, next: WORST_PACKET_LINK });
  for (let turn = 0; turn < 12; turn++)
    await s.apply(dispatch, addOne(turn % 2 === 0 ? 'c0' : 'c1'));
  await s.advanceTime(2_000);
  expect(await s.read(tallyShown, 'c0')).toBe(12);
  expect(await s.read(tallyShown, 'c1')).toBe(12);
  expect(await s.read(inSync)).toBe(true);
});

test('a phone cannot connect to a stopped server, and misses nothing once it is back', async () => {
  await using s = await ROOM_TARGET.open(TWO_PHONES);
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
  await using s = await ROOM_TARGET.open({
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
  await using s = await ROOM_TARGET.open(TWO_PHONES);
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

test('generated commands carry the same payload as scripts and older domain commands still replay', async () => {
  const generated = await ROOM_TARGET.play(
    TWO_PHONES,
    async (session) => {
      const step = present(
        await session.propose(['domain'], createRng(1)),
        'a room command'
      );
      await session.perform(step);
    },
    null
  );
  expect(generated.failure).toBeNull();
  expect(generated.scenario.steps[0]?.args[0]).toHaveProperty('payload');
  const replay = await replayScenario(
    ROOM_TARGET,
    {
      ...TWO_PHONES,
      target: ROOM_TARGET.id,
      steps: [
        {
          action: 'domain',
          args: [
            { kind: 'domain', clientId: 'c0', command: 'add-one', args: {} },
          ],
        },
      ],
    },
    null
  );
  expect(replay.failure).toBeNull();
  expect(replay.observed).toMatchObject({ tally: 1 });
});
