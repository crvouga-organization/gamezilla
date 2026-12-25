import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationGame } from '@product/game-session-shared/game-definition';
import { lightCyclesConfig, movementTicksFor } from './light-cycles-config';
import { parseLightCyclesInput } from './light-cycles-input';
import { decodeLightCyclesPosition } from './light-cycles-position';

export function lightCyclesAutomation(
  simulation: RegisteredSimulation
): NonNullable<SimulationGame['continuousAutomation']> {
  const config = lightCyclesConfig();
  assert.positive(config.tickRate, 'light cycles tick rate must be positive');
  const deltaMs = 1000 / config.tickRate;
  const intervalMs = config.movementTicks * deltaMs;
  return {
    intervalMs,
    choose(position, side, context) {
      const state = decodeLightCyclesPosition(position);
      if (state === null || simulation.result(state) !== null) return null;
      assert.positive(
        intervalMs,
        'light cycles automation interval must be positive'
      );
      const movement = Math.floor(context.elapsedMs / intervalMs);
      const tick = (movement + 1) * config.movementTicks;
      const deciding = {
        ...state,
        phaseTick: movementTicksFor(state.speed, config.movementTicks) - 1,
      };
      return present(simulation.bots, 'simulation.bots').input(
        deciding,
        side,
        context.strength ?? 'medium',
        {
          tick,
          deltaMs,
          elapsedMs: tick * deltaMs,
          random: context.random,
        }
      );
    },
    async perform(ui, board, side, value) {
      const input = parseLightCyclesInput(value);
      if (input === null)
        throw new Error('Invalid automated Light Cycles turn');
      const index = ['white', 'black', 'red', 'blue'].indexOf(side);
      await ui.get(`${board}-arena-steer-${index}-${input.heading}`).tap();
    },
  };
}
