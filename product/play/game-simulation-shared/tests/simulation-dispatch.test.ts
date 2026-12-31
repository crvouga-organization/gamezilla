import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import { simulationActor } from '../src/simulation-actor';
import { SimulationDispatch } from '../src/simulation-dispatch';
import {
  RequestSimulationSnapshot,
  SimulationInputRelayed,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '../src/simulation-messages';
import { SimulationReplica } from '../src/simulation-replica';

function counter(predict: () => boolean) {
  return defineSimulation<number, number>(
    {
      initialize: () => 0,
      parseInput: (value) => (typeof value === 'number' ? value : null),
      result: () => null,
      step: (state, inputs) =>
        inputs.reduce((n, input) => n + input.value, state + 1),
    },
    {
      encode: String,
      decode: (text) => (Number.isFinite(Number(text)) ? Number(text) : null),
    },
    {
      tickRate: 60,
      snapshotRate: 20,
      maxQueuedInputs: 64,
      maxCatchUpTicks: 8,
      maxInputLeadTicks: 30,
    },
    {
      presentation: {
        interpolate: (previous, current, fraction) =>
          fraction < 1 ? previous : current,
        settle: (state) => state,
        canPresentPrediction: predict,
      },
    }
  );
}

function snapshot(revision: number, paused = false) {
  return SimulationStateChanged({
    version: 1,
    epoch: 'round',
    tick: revision,
    revision,
    paused,
    state: String(revision),
    acknowledged: {},
  });
}

function setup(watching = false, available = true) {
  const { clock, timers } = createHarnessClock();
  const flags = { ready: true, connected: true, predict: true, epoch: 'round' };
  const simulation = counter(() => flags.predict);
  let close: () => void = () => undefined;
  let requests = 0;
  const uninstall = installActorHost((name) => {
    if (!available) return null;
    const [caller, worker] = localPorts();
    actorEntry(simulationActor(name, simulation))(worker, clock, timers);
    close = worker.close;
    return {
      ...caller,
      post(value, transfer) {
        if (envelope(value)?.kind === 'ask') requests++;
        caller.post(value, transfer);
      },
    };
  });
  const accepted: Message[] = [];
  const sent: Message[] = [];
  const options = {
    simulation,
    gameId: 'counter',
    clock,
    generation: () => flags.epoch,
    isReady: () => flags.ready,
    watching: () => watching,
    accepted: (message: Message) => accepted.push(message),
    measure: () => undefined,
    send(message: Message) {
      sent.push(message);
      return flags.connected ? 'sent' : null;
    },
  };
  const replica = new SimulationReplica({
    ...options,
    send: (message): string | null => dispatch.send(message),
  });
  const dispatch = new SimulationDispatch(options, replica);
  return {
    dispatch,
    replica,
    clock,
    flags,
    sent,
    accepted,
    requests: () => requests,
    close: () => close(),
    [Symbol.dispose]() {
      dispatch.reset();
      uninstall();
    },
  };
}

async function deliver() {
  for (let turn = 0; turn < 24; turn++) await Promise.resolve();
}

test.each([true, false])(
  'invalid snapshots cannot poison later playback, actor available=%s',
  async (available) => {
    using session = setup(false, available);
    const { dispatch, replica, accepted } = session;
    dispatch.warm();
    expect(dispatch.samplePosition()).toBeNull();
    expect(replica.needsFeedback(0, 0)).toBe(false);
    dispatch.receive(
      SimulationStateChanged({ ...snapshot(8).payload, state: 'invalid' })
    );
    await deliver();
    expect(accepted).toHaveLength(0);
    dispatch.receive(snapshot(1));
    await deliver();
    expect(accepted).toHaveLength(1);
    expect(dispatch.samplePosition()).not.toBeNull();
    expect(replica.control('white', 3)).toBe(true);
    expect(replica.heldSides()).toEqual(['white']);
    replica.release();
    expect(replica.heldSides()).toEqual([]);
    expect(session.requests()).toBe(available ? 3 : 0);
  }
);

test('delayed frames cannot advance a different epoch or keep the clock running', async () => {
  using session = setup();
  const { dispatch, clock, flags } = session;
  dispatch.receive(snapshot(1));
  await deliver();
  const position = dispatch.samplePosition();
  dispatch.receive(snapshot(2));
  await deliver();
  flags.epoch = 'next';
  expect(dispatch.samplePosition()).toBe(position);
  clock.advance(1100);
  await deliver();
  expect(clock.nextDueAt()).toBeNull();
  expect(dispatch.samplePosition()).toBe(position);
});

test('prediction stops at confirmation, resumes on the actor, and reflects input without a render request', async () => {
  using session = setup();
  const { dispatch, replica, clock, flags, sent } = session;
  flags.predict = false;
  dispatch.warm();
  expect(session.requests()).toBe(0);
  dispatch.receive(snapshot(1));
  await deliver();
  expect(dispatch.samplePosition()).toBe('1');
  expect(replica.control('white', 20)).toBe(true);
  expect(sent.map((message) => message.type)).toEqual([
    SubmitSimulationInput.type,
  ]);
  await deliver();
  clock.advance(17);
  await deliver();
  expect(dispatch.samplePosition()).toBe('1');
  flags.predict = true;
  clock.advance(17);
  await deliver();
  const predicted = dispatch.samplePosition();
  expect(Number(predicted)).toBeGreaterThan(20);
  const requests = session.requests();
  for (let i = 0; i < 120; i++)
    expect(dispatch.samplePosition()).toBe(predicted);
  expect(session.requests()).toBe(requests);
  dispatch.receive(snapshot(2, true));
  await deliver();
  expect(dispatch.samplePosition()).toBe('2');
  expect(clock.nextDueAt()).toBeNull();
  expect(replica.control('white', 1)).toBe(false);
});

test('spectator playback uses the actor clock and never advances an invisible view', async () => {
  using session = setup(true);
  const { dispatch, clock, replica } = session;
  dispatch.receive(snapshot(1));
  await deliver();
  clock.advance(50);
  dispatch.receive(snapshot(10));
  await deliver();
  expect(dispatch.samplePosition()).not.toBeNull();
  const tick = replica.sampledTick();
  if (tick === null) throw new Error('Expected a spectator tick');
  clock.advance(17);
  await deliver();
  const position = dispatch.samplePosition();
  expect(replica.sampledTick()).toBeGreaterThan(tick);
  dispatch.setVisible(false);
  dispatch.setVisible(false);
  await deliver();
  expect(session.requests()).toBe(3);
  expect(clock.nextDueAt()).toBeNull();
  clock.advance(1500);
  expect(dispatch.samplePosition()).toBe(position);
  dispatch.setVisible(true);
  await deliver();
  dispatch.receive(snapshot(11));
  await deliver();
  expect(session.accepted).toHaveLength(3);
});

test.each(['stall', 'close'])(
  'a worker %s replays pending snapshots once and keeps local control',
  async (failure) => {
    using session = setup();
    const { dispatch, clock, replica, accepted, flags } = session;
    dispatch.receive(snapshot(1));
    expect(dispatch.healthCheckInMs()).toBe(500);
    if (failure === 'stall') {
      clock.advance(499);
      dispatch.checkHealth();
      expect(dispatch.healthCheckInMs()).toBe(1);
      clock.advance(1);
      dispatch.checkHealth();
    } else session.close();
    await deliver();
    expect(dispatch.healthCheckInMs()).toBe(Infinity);
    expect(accepted).toHaveLength(1);
    dispatch.receive(snapshot(failure === 'stall' ? 31 : 2));
    expect(accepted).toHaveLength(2);
    expect(dispatch.samplePosition()).not.toBeNull();
    expect(replica.control('white', 5)).toBe(true);
    expect(session.sent).toHaveLength(1);
    flags.connected = false;
    expect(dispatch.send(RequestSimulationSnapshot({ version: 1 }))).toBeNull();
    expect(session.requests()).toBe(1);
  }
);

test('dispatch ignores unready and obsolete work, and accepts relays after a snapshot', async () => {
  using session = setup();
  const { dispatch, flags, accepted } = session;
  const relay = SimulationInputRelayed({
    version: 1,
    epoch: 'round',
    playerId: 'black',
    sequence: 1,
    tick: 2,
    at: 0,
    value: 5,
  });
  flags.ready = false;
  dispatch.receive(snapshot(1));
  flags.ready = true;
  dispatch.receive(RequestSimulationSnapshot({ version: 1 }));
  expect(session.requests()).toBe(0);
  dispatch.receive(snapshot(1));
  flags.epoch = 'next';
  await deliver();
  dispatch.receive(snapshot(2));
  expect(accepted).toEqual([]);
  dispatch.reset();
  flags.epoch = 'round';
  dispatch.receive(relay);
  dispatch.receive(snapshot(1));
  await deliver();
  dispatch.receive(relay);
  await deliver();
  expect(accepted.map((message) => message.type)).toEqual([
    SimulationStateChanged.type,
    relay.type,
  ]);
  expect(Number(dispatch.samplePosition())).toBeGreaterThan(5);
});

const EVERY_MS = 1000 / 60;
const PARTS = 8;
const SETTLED = 90;

// regression: a-worker-that-rested-held-up-the-picture
test('the picture moves on at every refresh, also when the worker is late with it', async () => {
  using session = setup();
  const { dispatch, replica, clock } = session;
  const ticks: number[] = [];
  dispatch.receive(snapshot(1));
  await deliver();
  for (let refresh = 1; refresh < 2 * SETTLED; refresh += 1) {
    const isWorkerLate = refresh > SETTLED && refresh % 5 > 2;
    for (let part = 0; part < PARTS; part += 1) {
      clock.advance(EVERY_MS / PARTS);
      if (!isWorkerLate) await deliver();
    }
    const at = clock.now();
    dispatch.samplePosition(at, { at, everyMs: EVERY_MS });
    ticks.push(replica.sampledTick() ?? Number.NaN);
    if (refresh % 3 === 0) dispatch.receive(snapshot(1 + refresh));
    await deliver();
  }
  const settled = ticks.slice(SETTLED);
  const [first = Number.NaN] = settled;
  expect(settled).toEqual(settled.map((_, refresh) => first + refresh));
});
