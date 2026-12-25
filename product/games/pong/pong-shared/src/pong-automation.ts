import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import type { SimulationGame } from '@product/game-session-shared/game-definition';
import { pongReactionTicks } from './pong-bot';
import { pongConfig } from './pong-config';
import { parsePongInput } from './pong-state';

export function pongAutomation(
  simulation: RegisteredSimulation
): NonNullable<SimulationGame['continuousAutomation']> {
  const config = pongConfig();
  const reactionTicks = pongReactionTicks(config, 'medium');
  assert.positive(config.tickRate, 'pong tickRate must be positive');
  const deltaMs = 1000 / config.tickRate;
  const intervalMs = reactionTicks * deltaMs;
  return {
    intervalMs,
    choose(position, side, context) {
      const state = simulation.codec.decode(position);
      if (state === null || simulation.result(state) !== null) return null;
      const strength = context.strength ?? 'medium';
      const period = pongReactionTicks(config, strength);
      assert.positive(intervalMs, 'automation intervalMs must be positive');
      assert.positiveInteger(period, 'bot reaction period must be positive');
      const sample = Math.floor(context.elapsedMs / intervalMs) * reactionTicks;
      const reaction = Math.floor(sample / period) * period;
      if (reaction <= sample - reactionTicks) return null;
      const tick = reaction + 1;
      return present(simulation.bots, 'simulation.bots').input(
        state,
        side,
        strength,
        {
          tick,
          deltaMs,
          elapsedMs: (tick - 1) * deltaMs,
          random: context.random,
        }
      );
    },
    async perform(ui, board, side, value) {
      const input = parsePongInput(value);
      if (input === null || input.kind !== 'target')
        throw new Error('Invalid automated Pong target');
      await ui
        .get(`${board}-${side}-control`)
        .input(String(Math.round(input.target * 1000)));
    },
  };
}
