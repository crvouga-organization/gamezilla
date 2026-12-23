import { scenarioAction } from '@product/app-harness/actor-ui';

export const setGameSessionAvailability = scenarioAction({
  name: 'setGameSessionAvailability',
  act: async (s, spaceId: string, available: boolean) => {
    await s.harness.roomNode.services.setAvailability(
      `space:${spaceId}`,
      available
    );
    await s.session.waitForIdle();
  },
});
