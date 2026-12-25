import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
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
