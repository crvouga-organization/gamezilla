import { expect, test } from 'bun:test';
import { GAME_AUTOMATIONS } from '@product/game-catalog-shared/game-automations';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';

test('the automation catalog contains actual registered adapters only', () => {
  // regression: simulation-automation-catalog-undefined
  expect(GAME_AUTOMATIONS).not.toContain(undefined);
  expect(GAME_AUTOMATIONS.length).toBeGreaterThan(0);
  for (const definition of GAME_DEFINITIONS)
    if (definition.automation !== undefined)
      expect(GAME_AUTOMATIONS).toContain(definition.automation);
});
