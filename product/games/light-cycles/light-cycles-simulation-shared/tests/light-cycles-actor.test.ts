import { expect, test } from 'bun:test';
import { openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
import { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import {
  decodeLightCyclesPosition,
  lightCyclesPositionCodec,
  lightCyclesStart,
} from '@product/light-cycles-shared/light-cycles-position';
import trio from '../src/light-cycles-3-simulation.actor';
import quad from '../src/light-cycles-4-simulation.actor';
import duel from '../src/light-cycles-simulation.actor';

const work = {
  epoch: 'race',
  at: 0,
  watching: true,
  origin: { seed: 'race', bots: [] },
  target: 0,
};

function raceSnapshot(position: string) {
  return {
    version: 1,
    epoch: 'race',
    paused: false,
    acknowledged: {},
    state: position,
  } as const;
}

test('Light Cycles actors unpack trails and buffer spectator frames for every seat count', async () => {
  for (const [count, game, entry] of [
    [2, lightCyclesDuelShared, duel],
    [3, lightCyclesTrioShared, trio],
    [4, lightCyclesQuadShared, quad],
  ] as const) {
    const simulation = present(
      game.registration.simulation,
      'Light Cycles simulation'
    );
    const state = lightCyclesStart(count, 3, { trailLimit: 12 });
    const position = lightCyclesPositionCodec(count).encode(state);
    const ref = openActor(
      simulationActor(game.registration.rules.id + '-simulation', simulation),
      {
        host: () => {
          const [client, server] = localPorts();
          entry(server);
          return client;
        },
      }
    );
    const snapshot = raceSnapshot(position);
    try {
      const frame = await ref.ask({
        ...work,
        message: SimulationStateChanged({ ...snapshot, revision: 1, tick: 0 }),
      });
      expect(frame?.watched?.state).toEqual(
        lightCyclesPositionCodec(count).decode(position)
      );
      expect(
        decodeLightCyclesPosition(simulation.codec.encode(frame?.state))?.trails
      ).toBe(state.trails);
      expect(
        await ref.ask({
          ...work,
          message: SimulationStateChanged({
            ...snapshot,
            revision: 2,
            tick: 2,
            state: 'broken',
          }),
        })
      ).toBeNull();
      const next = await ref.ask({
        ...work,
        at: 40,
        message: SimulationStateChanged({ ...snapshot, revision: 2, tick: 3 }),
      });
      expect(next?.watched?.tick).toBeGreaterThan(0);
      expect(next?.watched?.tick).toBeLessThan(3);
      expect(
        (await ref.ask({ ...work, at: 180, message: null }))?.watched?.tick
      ).toBeGreaterThan(0);
    } finally {
      ref.stop();
    }
  }
});

function streamedRace(watching: boolean) {
  const simulation = present(
    lightCyclesQuadShared.registration.simulation,
    'simulation'
  );
  let now = 0;
  const clock = { now: () => now };
  const ref = openActor(
    simulationActor('light-cycles-4-simulation', simulation),
    {
      host: () => {
        const [client, server] = localPorts();
        quad(server, clock, {
          setInterval: () => 1,
          clearInterval: () => {},
          setTimeout: () => 1,
          clearTimeout: () => {},
        });
        return client;
      },
    }
  );
  let decodes = 0;
  const options = {
    simulation,
    clock,
    send: () => 'sent',
    measure: () => {},
    watching: () => watching,
    origin: () => work.origin,
  };
  const local = new SimulationReplica(options);
  const replica = new SimulationReplica({
    ...options,
    simulation: {
      ...simulation,
      codec: {
        ...simulation.codec,
        decode: (position) => {
          decodes++;
          return simulation.codec.decode(position);
        },
      },
    },
  });
  return {
    ref,
    simulation,
    replica,
    local,
    advance: (ms: number) => {
      now += ms;
    },
    clock,
    decodes: () => decodes,
  };
}

test.each([true, false])(
  'streamed Light Cycles replies omit decoded trails and recover local playback, watching=%s',
  async (watching) => {
    const { ref, simulation, replica, local, clock, advance, decodes } =
      streamedRace(watching);
    const codec = lightCyclesPositionCodec(4);
    const board = {
      ...lightCyclesStart(4, 3, { trailLimit: 24 }),
      phase: 'running' as const,
    };
    try {
      for (const tick of [0, 1]) {
        advance(tick * 34);
        const state = codec.encode({ ...board, phaseTick: 6 + tick });
        const message = SimulationStateChanged({
          ...raceSnapshot(state),
          revision: tick + 1,
          tick,
        });
        const frame = present(
          await ref.ask({
            ...work,
            watching,
            stream: true,
            ...(!watching && {
              player: { input: 0, onDevice: false, held: [] },
            }),
            at: clock.now(),
            message,
          }),
          'streamed response'
        );
        expect(frame.state).toBeNull();
        expect(frame.predicted).toBeNull();
        expect(frame.states).toHaveLength(0);
        expect(frame.pending).toHaveLength(0);
        expect(JSON.stringify(frame)).not.toContain(board.trails);
        expect(replica.receive(message, work.epoch, frame)).toBe(true);
        replica.prepare(frame);
        expect(local.receive(message, work.epoch)).toBe(true);
        const shown = present(frame.position, 'streamed position');
        expect(shown.position).toBe(simulation.codec.encode(local.sample()));
        replica.display(shown);
        expect(decodes()).toBe(0);
      }
      if (!watching) {
        const input = { round: 1, heading: 'up' };
        expect(replica.control('white', input)).toBe(true);
        expect(local.control('white', input)).toBe(true);
      }
      replica.offload(undefined);
      advance(34);
      const recovered = replica.sample();
      expect(recovered).toEqual(local.sample());
      expect(decodes()).toBeGreaterThan(0);
      const count = decodes();
      expect(replica.sample()).toEqual(recovered);
      expect(decodes()).toBe(count);
    } finally {
      ref.stop();
    }
  }
);
