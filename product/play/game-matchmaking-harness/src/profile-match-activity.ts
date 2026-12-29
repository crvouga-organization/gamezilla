import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorUsername } from '@product/test-world-harness/run-scope';

async function shownFigures(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  const read = async (handle: string) => {
    const element = ui.get(handle);
    return (await element.isVisible()) ? await element.text() : null;
  };
  return { ui, read };
}

export async function recordWithPerson(
  s: ProductHarness,
  actor: string,
  other: string
) {
  const { read } = await shownFigures(s, actor);
  const person = await read(Handles.friendUserUsername);
  if (person !== `@${actorUsername(s, other)}`)
    return { won: null, lost: null };
  return {
    won: await read('profile-head-to-head-won'),
    lost: await read('profile-head-to-head-lost'),
  };
}

export async function profileMatchActivity(s: ProductHarness, actor: string) {
  const { ui, read } = await shownFigures(s, actor);
  return {
    finished: await read('profile-matches-finished'),
    won: await read('profile-matches-won'),
    drawn: await read('profile-matches-drawn'),
    feed: await read('profile-match-activity-feed'),
    empty: await ui.get('profile-match-activity-empty').isVisible(),
  };
}
