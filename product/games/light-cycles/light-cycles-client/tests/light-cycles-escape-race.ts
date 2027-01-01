import { present } from '@platform/assert-shared/present';
import type { SimulationInput } from '@platform/turn-game-shared/simulation';
import {
  LIGHT_CYCLES_CONFIG,
  type LightCyclesRiderCount,
  type LightCyclesSeat,
  movementTicksFor,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import type { LightCyclesHeading } from '@product/light-cycles-shared/light-cycles-heading';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';

type Command = readonly [
  LightCyclesSeat,
  LightCyclesHeading,
  ('brake' | 'boost')?,
];

const games = {
  2: lightCyclesDuelShared,
  3: lightCyclesTrioShared,
  4: lightCyclesQuadShared,
};

// Start at the registered game's countdown. No cells or crash events are staged.
export function race(count: LightCyclesRiderCount, ...settings: string[]) {
  const { rules, simulation } = games[count].registration;
  const sim = present(simulation, 'registered simulation');
  const configure = present(rules.configuration, 'course settings');
  const codec = lightCyclesPositionCodec(count);
  let initial = rules.initial();
  for (const name of settings)
    initial = present(configure.apply(initial, name), 'valid course choice');
  let state: unknown = present(sim.codec.decode(initial), 'starting position');
  const bots = new Set<LightCyclesSeat>();
  let tick = 0;
  const deltaMs = 1000 / sim.timing.tickRate;
  function advance(ticks: number, ...commands: Command[]) {
    for (let i = 0; i < ticks; i++) {
      tick++;
      const inputs: SimulationInput<unknown>[] = i
        ? []
        : commands.map(([playerId, heading, drive], sequence) => ({
            playerId,
            sequence: tick * 4 + sequence,
            tick,
            value: { round: 1, heading, drive },
          }));
      const context = {
        tick,
        deltaMs,
        elapsedMs: tick * deltaMs,
        random: () => 0,
      };
      for (const playerId of bots)
        inputs.push({
          playerId,
          sequence: tick,
          tick,
          value: present(sim.bots, 'rival bot').input(
            state,
            playerId,
            'hard',
            context
          ),
        });
      state = sim.step(state, inputs, context);
    }
    return sim.codec.encode(state);
  }
  advance(LIGHT_CYCLES_CONFIG.countdownTicks);
  const cadence = movementTicksFor(
    present(codec.decode(initial), 'course').speed
  );
  return {
    bots,
    advance,
    tick: () => tick,
    move: (steps: number, ...commands: Command[]) =>
      advance(steps * cadence, ...commands),
    read: (position: string) =>
      present(codec.decode(position), 'observed position'),
  };
}
