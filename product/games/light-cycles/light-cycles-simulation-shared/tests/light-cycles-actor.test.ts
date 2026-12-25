import { expect, test } from 'bun:test';
import { openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { present } from '@platform/assert-shared/present';
import { simulationActor } from '@product/game-simulation-shared/simulation-actor';
import { SimulationStateChanged } from '@product/game-simulation-shared/simulation-messages';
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
