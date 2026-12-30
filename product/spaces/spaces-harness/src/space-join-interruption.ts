import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { spaceBarShown } from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { openSpaceLink } from './space-actions';

export const askToJoinWithoutAnswer = scenarioAction({
  name: 'askToJoinWithoutAnswer',
  act: async (s, actorId: string, link: string) => {
    await Promise.resolve(openSpaceLink.act(s, actorId, link));
    const barrier = s.harness.net.holdHttp(actorId, '/api/mutations', {
      admitted: false,
    });
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.spaceJoin).tap({ timeoutMs: 15_000 });
    await pollUntil(
      s,
      async () => (barrier.requestsStarted() > 0 ? true : null),
      {
        maxMs: 5_000,
        description: 'join submitted without an answer',
      }
    );
  },
});

export async function joinUnconfirmedShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.spaceJoinNotConfirmed).isVisible();
}

export async function lobbyShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const ui = await actorUi(s, actorId);
  return (
    (await ui.get(Handles.spacesListReady).isVisible()) &&
    !(await ui.get(Handles.spaceJoinPrompt).isVisible()) &&
    !(await spaceBarShown(ui))
  );
}

export async function joinClaimShown(
  s: ProductHarness,
  actorId: string,
  link: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const spaceId = /^\/space\/([^/?#]+)/.exec(link)?.[1];
  if (spaceId === undefined) throw new Error(`Not a space link: ${link}`);
  const ui = await actorUi(s, actorId);
  return (
    (await ui.get(Handles.spaceMiniplayerOpen(spaceId)).isVisible()) ||
    ((await s.actors.get(actorId)?.currentPath()) === link &&
      (await spaceBarShown(ui)))
  );
}
