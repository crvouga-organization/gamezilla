import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { HARNESS_PRIMARY_SERVER_ID } from '@product/test-world-harness/server-nodes';
import { openTab } from '@product/test-world-harness/shell-actions';
import { Handles } from '@product/test-ids-shared/handles';

const TROUBLE_MS = 1_000;

export const runIntoTrouble = scenarioAction({
  name: 'runIntoTrouble',
  act: async (s, actorId: string) => {
    await actorUi(s, actorId);
    s.harness.crash(HARNESS_PRIMARY_SERVER_ID);
    await s.session.advanceTime(TROUBLE_MS);
    s.harness.restart(HARNESS_PRIMARY_SERVER_ID);
    await s.session.waitForIdle();
  },
});

export const leaveForProfile = scenarioAction({
  name: 'leaveForProfile',
  act: async (s, actorId: string) => {
    await Promise.resolve(openTab.act(s, actorId, Handles.tabProfile));
  },
});
