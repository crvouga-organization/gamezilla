import { scenarioAction } from '@product/test-world-harness/actor-ui';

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
