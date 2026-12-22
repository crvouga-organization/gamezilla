import { scenarioAction } from '@libs/harness-ts/actor-ui';
import { configureGameSession } from './game-session-ui';
import { dealKnownHandsOnStart } from './room-draws';

export const agreeToRematch = scenarioAction({
  name: 'agreeToRematch',
  act: async (s, first: string, ...others: readonly string[]) => {
    const people = [first, ...others];
    for (const [index, person] of people.entries()) {
      if (index === people.length - 1)
        await dealKnownHandsOnStart(s, person, 'start');
      await configureGameSession(s, person, { operation: 'rematch' });
    }
  },
});
