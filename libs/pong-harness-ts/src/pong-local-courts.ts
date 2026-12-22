import { ensureActor, scenarioAction } from '@libs/harness-ts/actor-ui';

export const prepareLocalPongViewer = scenarioAction({
  name: 'prepareLocalPongViewer',
  act: async (s) => {
    await ensureActor(s, 'carol');
  },
});
