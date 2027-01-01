import { followSearchSignIn } from '@product/friends-harness/person-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { caps, visible } from '@product/test-world-harness/observations';
import { HARNESS_PRIMARY_SERVER_ID } from '@product/test-world-harness/server-nodes';

const WAIT_MS = 15_000;

export const openAddress = scenarioAction({
  name: 'openAddress',
  act: async (s, actorId: string, path: string) => {
    await actorUi(s, actorId);
    const actor = s.actors.get(actorId);
    if (actor === undefined) throw new Error(`${actorId} has no app open`);
    await actor.openLink(path);
    await s.session.waitForIdle();
  },
});

export const followNotFoundWayBack = scenarioAction({
  name: 'followNotFoundWayBack',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.routeNotFoundAction).tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export async function notFoundShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.routeNotFound]);
}

export async function notFoundWayBackOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.routeNotFoundAction]);
}

export const lookForPeople = scenarioAction({
  name: 'lookForPeople',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.tabSearch).tap({ timeoutMs: WAIT_MS });
    const name = ui.get(Handles.searchInput);
    await name.expect.visible({ timeoutMs: WAIT_MS });
    await name.input('bob');
    // Typing also searches games locally. A guest chooses the people prompt
    // to contact the service without completing sign-in.
    await Promise.resolve(followSearchSignIn.act(s, actorId));
  },
});

export const leaveAppOutdated = scenarioAction({
  name: 'leaveAppOutdated',
  act: async (s, actorId: string) => {
    await actorUi(s, actorId);
    await s.harness.appBuilds.set(actorId, 'outdated');
  },
});

export const updateApp = scenarioAction({
  name: 'updateApp',
  act: async (s, actorId: string) => {
    await s.harness.appBuilds.set(actorId, 'current');
    const modelled = caps(s).includes('partition');
    if (modelled) s.session.network.heal(HARNESS_PRIMARY_SERVER_ID, actorId);
    await s.runtime.restartActor(actorId);
    await actorUi(s, actorId);
    if (!modelled) {
      const actor = s.actors.get(actorId);
      if (actor?.network.isOffline()) await actor.network.restore();
    }
  },
});

export async function updateRequested(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return visible(s, actorId, [Handles.appUpdateRequired]);
}
