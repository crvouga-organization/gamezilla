import { expect, test } from 'bun:test';
import {
  defineGame,
  type SimulationGame,
} from '@product/game-session-shared/game-definition';
import { present } from '@platform/assert-shared/present';
import { continuousRaceGame } from './reference-continuous-game';

test('continuous input automation registers without a turn decision or legal move list', () => {
  // regression: continuous-automation-registration-dropped
  const continuous = {
    intervalMs: 100,
    choose: () => 3,
    perform: async () => {},
  };
  const game: SimulationGame = {
    rules: continuousRaceGame.registration.rules,
    simulation: present(
      continuousRaceGame.registration.simulation,
      'continuousRaceGame.registration.simulation'
    ),
    capabilities: continuousRaceGame.capabilities,
    continuousAutomation: continuous,
  };
  const definition = defineGame(game);
  expect(definition.automation).toMatchObject({ continuous });
  expect(definition.automation).not.toHaveProperty('turns');
});
