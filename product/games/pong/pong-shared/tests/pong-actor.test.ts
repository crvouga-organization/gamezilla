import { expect, test } from 'bun:test';
import { installActorHost, openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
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

test('Pong spectator frames arrive interpolated and resume locally after disconnect', async () => {
  const ref = openActor(simulationActor('pong-simulation', simulation));
  let now = 0;
  let interpolations = 0;
  const replica = new SimulationReplica({
    simulation: {
      ...simulation,
      presentation: {
        ...simulation.presentation,
        interpolate: (...args) => {
          interpolations++;
          return simulation.presentation.interpolate(...args);
        },
      },
    },
    clock: { now: () => now },
    send: () => null,
    watching: () => true,
    measure: () => {},
  });
  try {
    replica.offload(() => {});
    for (const tick of [0, 3]) {
      now = tick * 8;
      const message = SimulationStateChanged({
        ...snapshot.payload,
        revision: tick + 1,
        tick,
      });
      const frame = present(
        await ref.ask({ ...work, watching: true, message, at: now }),
        'spectator snapshot'
      );
      replica.receive(message, work.epoch, frame);
      replica.prepare(frame);
      replica.sample();
    }
    now = 36;
    const frame = present(
      await ref.ask({ ...work, watching: true, message: null, at: now }),
      'spectator frame'
    );
    expect(frame.state).toBeNull();
    expect(frame.watched?.tick).toBeGreaterThan(0);
    expect(frame.watched?.tick).toBeLessThan(3);
    replica.prepare(frame);
    expect(replica.sample()).toEqual(frame.watched?.state);
    expect(interpolations).toBe(0);
    replica.offload(undefined);
    expect(replica.sample()).not.toBeNull();
    expect(replica.sampledTick()).toBe(present(frame.watched, 'frame').tick);
    now += 8;
    expect(replica.sample()).not.toBeNull();
    expect(interpolations).toBeGreaterThan(0);
  } finally {
    ref.stop();
  }
});

test('Pong requests more ticks before exhausting prepared prediction', async () => {
  const ref = openActor(simulationActor('pong-simulation', simulation));
  const targets: number[] = [];
  let now = 0;
  const replica = new SimulationReplica({
    simulation: {
      ...simulation,
      step: () => {
        throw new Error('unexpected UI simulation');
      },
    },
    clock: { now: () => now },
    send: () => null,
    watching: () => false,
    measure: () => {},
  });
  try {
    const initial = present(
      await ref.ask({ ...work, target: 0 }),
      'initial frame'
    );
    replica.offload((target) => targets.push(target));
    replica.receive(snapshot, work.epoch, initial);
    replica.prepare(initial);
    expect(replica.sample()).not.toBeNull();
    expect(targets).toEqual([]);
    now = 32;
    expect(replica.sample()).not.toBeNull();
    expect(targets[0]).toBeGreaterThan(initial.states.length);
    replica.prepare(
      present(
        await ref.ask({
          ...work,
          message: null,
          target: present(targets[0], 'future tick'),
        }),
        'next frame'
      )
    );
    now = 64;
    expect(replica.sample()).not.toBeNull();
  } finally {
    ref.stop();
  }
});

function pongPlayer() {
  const { clock, timers } = createHarnessClock();
  const ref = openActor(simulationActor('pong-simulation', simulation), {
    host: () => {
      const [caller, worker] = localPorts();
      entry(worker, clock, timers);
      return caller;
    },
  });
  const local = new SimulationReplica({
    simulation,
    clock,
    origin: () => origin,
    send: () => 'sent',
    watching: () => false,
    measure: () => {},
  });
  const player = { input: 0, onDevice: false, held: ['white'] as const };
  let latest: string | undefined;
  ref.subscribe((frame) => {
    latest = frame.position;
  });
  const deliver = async (
    message: Parameters<SimulationReplica['receive']>[0]
  ) => {
    const frame = present(
      await ref.ask({
        ...work,
        at: clock.now(),
        stream: true,
        player,
        message,
      }),
      'player frame'
    );
    expect(frame.states).toHaveLength(0);
    expect(frame.pending).toHaveLength(0);
    expect(frame.predicted).toBeNull();
    expect(frame.state).toBeNull();
    expect(local.receive(message, work.epoch)).toBe(true);
    expect(frame.position?.position).toBe(
      simulation.codec.encode(local.sample())
    );
    expect(frame.position?.tick).toBe(
      present(local.sampledTick(), 'sampled tick')
    );
    return frame;
  };
  return { clock, local, deliver, ref, latest: () => latest };
}

test('the Pong player stream matches local rollback and correction without cloning predicted courts', async () => {
  const { clock, local, deliver, ref, latest } = pongPlayer();
  try {
    await deliver(snapshot);
    const relay = SimulationInputRelayed({
      version: 1,
      epoch: work.epoch,
      playerId: 'white',
      sequence: 1,
      tick: 2,
      at: 1,
      value: { kind: 'direction', direction: 1 },
    });
    await deliver(relay);
    const tickMs = 1000 / simulation.timing.tickRate;
    for (let i = 0; i < 12; i++) {
      clock.advance(tickMs);
      await Promise.resolve();
      await Promise.resolve();
      expect(latest()).toBe(simulation.codec.encode(local.sample()));
      if (i === 2) {
        const corrected = await deliver(
          SimulationStateChanged({ ...snapshot.payload, revision: 2, tick: 3 })
        );
        expect(corrected.playerErrors?.[0]).toBeGreaterThan(0);
      }
    }
  } finally {
    ref.stop();
  }
  expect(clock.nextDueAt()).toBeNull();
});

test('a Pong input previews from the streamed snapshot once and survives loss of the actor', async () => {
  const { clock, local, deliver, ref } = pongPlayer();
  let sent = 0;
  let decoded = 0;
  const replica = new SimulationReplica({
    simulation: {
      ...simulation,
      codec: {
        ...simulation.codec,
        decode: (encoded) => {
          decoded++;
          return simulation.codec.decode(encoded);
        },
      },
    },
    clock,
    origin: () => origin,
    send: () => {
      sent++;
      return 'sent';
    },
    watching: () => false,
    measure: () => {},
  });
  try {
    const frame = await deliver(snapshot);
    expect(replica.receive(snapshot, work.epoch, frame)).toBe(true);
    replica.prepare(frame);
    const shown = present(frame.position, 'streamed position');
    replica.display(shown);
    expect(decoded).toBe(0);
    const input = { kind: 'direction', direction: 1 };
    expect(replica.control('white', input)).toBe(true);
    expect(local.control('white', input)).toBe(true);
    expect(sent).toBe(1);
    expect(replica.needsFeedback(0, shown.tick)).toBe(true);
    clock.advance(17);
    const preview = replica.sample();
    expect(preview).toEqual(local.sample());
    expect(preview).toMatchObject({ paddles: { left: { input } } });
    expect(decoded).toBe(1);
    replica.offload(undefined);
    clock.advance(17);
    expect(replica.sample()).toEqual(local.sample());
    expect(decoded).toBe(1);
    expect(sent).toBe(1);
  } finally {
    ref.stop();
  }
});
