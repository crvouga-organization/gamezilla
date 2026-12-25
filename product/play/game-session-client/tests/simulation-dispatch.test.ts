import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { envelope, localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { SimulationDispatch } from '@product/game-simulation-shared/simulation-dispatch';
import {
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { raceGame } from './reference-race-game';

function installSimulation() {
  const simulation = present(
    raceGame.registration.simulation,
    'test simulation'
  );
  let close = () => {};
  const uninstall = installActorHost((name) => {
    const [caller, worker] = localPorts();
    actorEntry(simulationActor(name, simulation))(worker);
    close = worker.close;
    return caller;
  });
  return { simulation, uninstall, close: () => close() };
}

const snapshot = (revision: number) =>
  SimulationStateChanged({
    version: 1,
    epoch: 'race',
    paused: false,
    revision,
    tick: revision,
    state: raceGame.registration.rules.initial(),
    acknowledged: {},
  });

test.each(['closed', 'stalled'])(
  'remote simulation predicts and sends synchronously, fences refresh and survives a %s actor',
  async (failure) => {
    const { simulation, uninstall, close } = installSimulation();
    const sent: number[] = [];
    let now = 0;
    let accepted = Promise.withResolvers<void>();
    const options = {
      simulation,
      gameId: raceGame.registration.rules.id,
      clock: { now: () => now },
      generation: () => 'race',
      isReady: () => true,
      watching: () => false,
      measure: () => {},
      accepted: () => accepted.resolve(),
      send: (message: Parameters<SimulationReplica['receive']>[0]) => {
        if (SubmitSimulationInput.is(message))
          sent.push(message.payload.sequence);
        return 'sent';
      },
    };
    const replica = new SimulationReplica({
      ...options,
      send: (message): string | null => dispatch.send(message),
    });
    const dispatch = new SimulationDispatch(options, replica);
    try {
      dispatch.receive(snapshot(1));
      dispatch.reset();
      dispatch.receive(snapshot(2));
      await accepted.promise;
      expect(replica.sample()).not.toBeNull();
      expect(replica.control('white', 8)).toBe(true);
      expect(sent).toEqual([1]);
      now = 17;
      expect(simulation.codec.encode(replica.sample())).toContain(
        '6:white:1:8'
      );
      now = 250;
      expect(replica.sample()).toBeNull();
      accepted = Promise.withResolvers<void>();
      dispatch.receive(snapshot(3));
      if (failure === 'closed') close();
      else {
        now += 501;
        dispatch.checkHealth();
      }
      await accepted.promise;
      expect(replica.sample()).not.toBeNull();
      expect(sent).toEqual([1]);
      dispatch.receive(snapshot(4));
      expect(replica.isStale()).toBe(false);
    } finally {
      dispatch.reset();
      uninstall();
    }
  }
);

function installSpectator() {
  const { clock, timers } = createHarnessClock();
  const simulation = present(
    raceGame.registration.simulation,
    'race simulation'
  );
  let requests = 0;
  const uninstall = installActorHost((name) => {
    const [caller, worker] = localPorts();
    actorEntry(simulationActor(name, simulation))(worker, clock, timers);
    return {
      ...caller,
      post(value, transfer) {
        if (envelope(value)?.kind === 'ask') requests++;
        caller.post(value, transfer);
      },
    };
  });
  return { clock, simulation, uninstall, requests: () => requests };
}

test('spectator playback advances and encodes in the actor with no render requests', async () => {
  const { clock, simulation, uninstall, requests } = installSpectator();
  let accepted = Promise.withResolvers<void>();
  const options = {
    simulation: {
      ...simulation,
      codec: {
        ...simulation.codec,
        encode: () => {
          throw new Error('UI encoded a streamed position');
        },
      },
    },
    clock,
    gameId: raceGame.registration.rules.id,
    generation: () => 'race',
    watching: () => true,
    isReady: () => true,
    accepted: () => accepted.resolve(),
    measure: () => {},
    send: () => 'sent',
  };
  const replica = new SimulationReplica(options);
  const dispatch = new SimulationDispatch(options, replica);
  try {
    dispatch.receive(snapshot(1));
    await accepted.promise;
    clock.advance(50);
    accepted = Promise.withResolvers<void>();
    dispatch.receive(snapshot(10));
    await accepted.promise;
    const position = dispatch.samplePosition();
    const tick = present(replica.sampledTick(), 'first spectator tick');
    expect(clock.nextDueAt()).not.toBeNull();
    clock.advance(17);
    await Promise.resolve();
    expect(dispatch.samplePosition()).toBe(position);
    expect(replica.sampledTick()).toBeGreaterThan(tick);
    for (let i = 0; i < 120; i++) dispatch.samplePosition();
    expect(requests()).toBe(2);
    dispatch.setVisible(false);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(clock.nextDueAt()).toBeNull();
    expect(requests()).toBe(3);
  } finally {
    dispatch.reset();
    uninstall();
  }
  expect(clock.nextDueAt()).toBeNull();
});
