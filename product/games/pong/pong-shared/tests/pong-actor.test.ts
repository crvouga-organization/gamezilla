import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { installActorHost, openActor } from '@platform/async-shared/actor';
import { localPorts } from '@platform/async-shared/actor-protocol';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import {
  SimulationInputRelayed,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { pongGameShared } from '@product/pong-shared/pong-game';
import entry from '../src/pong-simulation.actor';

const simulation = present(
  pongGameShared.registration.simulation,
  'Pong simulation'
);
const origin = { seed: 'pong-actor', bots: [] };
const snapshot = SimulationStateChanged({
  version: 1,
  epoch: 'game',
  revision: 1,
  tick: 0,
  paused: false,
  acknowledged: {},
  state: simulation.codec.encode(simulation.initialize(origin.seed)),
});
const work = {
  message: snapshot,
  epoch: 'game',
  origin,
  at: 0,
  target: 15,
  watching: false,
};

test('Pong actor reproduces synchronous late-input rollback and rejects stale snapshots', async () => {
  const remove = installActorHost((name) => {
    expect(name).toBe('pong-simulation');
    const [caller, worker] = localPorts();
    entry(worker);
    return caller;
  });
  const ref = openActor(simulationActor('pong-simulation', simulation));
  try {
    const initial = await ref.ask(work);
    expect(initial?.states.length).toBe(15);
    expect(await ref.ask(work)).toBeNull();
    expect(await ref.ask({ ...work, epoch: 'other' })).toBeNull();
    const input = SimulationInputRelayed({
      version: 1,
      epoch: 'game',
      playerId: 'white',
      sequence: 1,
      tick: 2,
      at: 1,
      value: { kind: 'direction', direction: 1 },
    });
    const rolled = await ref.ask({ ...work, message: input });
    const replica = new SimulationReplica({
      simulation,
      clock: { now: () => 0 },
      origin: () => origin,
      send: () => null,
      watching: () => false,
      measure: () => {},
    });
    replica.receive(snapshot, 'game');
    replica.receive(input, 'game');
    expect(rolled?.states[2]).toEqual(replica.sample());
    expect(rolled?.states[14]).not.toEqual(initial?.states[14]);
  } finally {
    ref.stop();
    remove();
  }
});
