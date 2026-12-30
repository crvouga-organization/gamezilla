import sql from '@platform/sql-shared/sql';
import { notificationCardTestId } from '@product/notifications-shared/notification-id';
import { waitActiveSpace } from '@product/spaces-harness/space-ui';
import { spaceInviteNoticeSource } from '@product/spaces-shared/add-space-user-mutation';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import { onInbox } from './inbox-items';
import { expectPersonScreen } from './known-person-view';
import { presentValue } from './present-value';

const WAIT_MS = 10_000;

async function accountOf(s: ProductHarness, actorId: string): Promise<string> {
  return presentValue(await accountIdOf(s, actorId), `${actorId}'s account`);
}

async function invitationTo(
  s: ProductHarness,
  hostId: string
): Promise<string | null> {
  const host = await accountOf(s, hostId);
  const [space] = await s.harness.serverSql.sqlClient.query(sql<{
    readonly id: string;
  }>`
    SELECT id FROM spaces
    WHERE host_member_id = ${host} AND stopped_at IS NULL AND ended_at IS NULL
    ORDER BY created_at DESC, id ASC LIMIT 1`);
  return space === undefined
    ? null
    : notificationCardTestId(spaceInviteNoticeSource(space.id));
}

export async function playOffered(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  await expectPersonScreen(s, actorId, username);
  return (await actorUi(s, actorId)).get(Handles.friendPlay).isVisible();
}

export const askToPlay = scenarioAction({
  name: 'askToPlay',
  act: async (s, actorId: string, username: string) => {
    await expectPersonScreen(s, actorId, username);
    const play = (await actorUi(s, actorId)).get(Handles.friendPlay);
    await play.wait('enabled', { timeoutMs: WAIT_MS });
    await play.tap();
    await waitActiveSpace(s, actorId);
  },
});

export async function askedToPlayShown(
  s: ProductHarness,
  actorId: string,
  hostId: string
): Promise<boolean> {
  const card = await invitationTo(s, hostId);
  await onInbox(s, actorId);
  return (
    card !== null && (await (await actorUi(s, actorId)).get(card).isVisible())
  );
}

export const openAskToPlay = scenarioAction({
  name: 'openAskToPlay',
  act: async (s, actorId: string, hostId: string) => {
    const card = await invitationTo(s, hostId);
    await onInbox(s, actorId);
    const ui = await actorUi(s, actorId);
    await ui
      .get(presentValue(card, `a space hosted by ${hostId}`))
      .tap({ timeoutMs: WAIT_MS });
  },
});

export const letNobodyAskToPlay = scenarioAction({
  name: 'letNobodyAskToPlay',
  act: async (s, actorId: string) => {
    const owner = await accountOf(s, actorId);
    const at = new Date(s.session.ports.clock.now()).toISOString();
    await s.harness.serverSql.sqlClient.run(sql`
      INSERT INTO profile_privacy_settings (
        id, owner_id, space_invites_policy, created_at, updated_at
      ) VALUES (${owner}, ${owner}, ${'nobody'}, ${at}, ${at})
      ON CONFLICT (owner_id) DO UPDATE SET
        space_invites_policy = EXCLUDED.space_invites_policy, deleted_at = NULL`);
  },
});
