import sql from '@platform/sql-shared/sql';
import { waitActiveSpace } from '@product/spaces-harness/space-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { presentValue } from './present-value';

async function ownerOf(s: ProductHarness, actor: string) {
  return presentValue(await accountIdOf(s, actor), actor);
}

export const completeLesson = scenarioAction({
  name: 'completeLessonForFriendActivity',
  act: async (s, actor: string) => {
    const owner = await ownerOf(s, actor);
    const at = new Date(s.session.ports.clock.now()).toISOString();
    await s.harness.serverSql.sqlClient.run(sql`
      INSERT INTO game_lesson_completions (id, owner_id, game_id, lesson_id, created_at, updated_at)
      VALUES (${`${owner}:chess:check`}, ${owner}, 'chess', 'check', ${at}, ${at})`);
  },
});

export const hideActivity = scenarioAction({
  name: 'hideFriendActivity',
  act: async (s, actor: string) => {
    const owner = await ownerOf(s, actor);
    const at = new Date(s.session.ports.clock.now()).toISOString();
    await s.harness.serverSql.sqlClient.run(sql`
      INSERT INTO profile_privacy_settings (id, owner_id, activity_visibility, created_at, updated_at)
      VALUES (${owner}, ${owner}, 'nobody', ${at}, ${at})
      ON CONFLICT (owner_id) DO UPDATE SET activity_visibility = 'nobody'`);
  },
});

export async function recentLesson(
  s: ProductHarness,
  actor: string,
  friend: string
) {
  const ui = await actorUi(s, actor);
  const activity = ui.get(Handles.friendActivity(await ownerOf(s, friend)));
  return (
    (await activity.isVisible()) &&
    (await activity.text())?.includes('lesson') === true
  );
}

export async function recentInvitation(
  s: ProductHarness,
  actor: string,
  friend: string
) {
  const ui = await actorUi(s, actor);
  return ui
    .get(Handles.friendActivityPlay(await ownerOf(s, friend)))
    .isVisible();
}

export const askFromActivity = scenarioAction({
  name: 'askFromActivity',
  act: async (s, actor: string, friend: string) => {
    const ui = await actorUi(s, actor);
    await ui
      .get(Handles.friendActivityPlay(await ownerOf(s, friend)))
      .tap({ timeoutMs: 10_000 });
    await waitActiveSpace(s, actor);
  },
});
