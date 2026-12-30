import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { openSpaceLink, startSpace } from './space-actions';
import { shownSpaceLink } from './take-space-link';

export const prepareOwnSpace = scenarioAction({
  name: 'prepareOwnSpace',
  act: async (s, actorId: string, sharedLink: string) => {
    await Promise.resolve(startSpace.act(s, actorId));
    const ownLink = await shownSpaceLink(s, actorId);
    if (ownLink === null) throw new Error('The new space did not open');
    await Promise.resolve(openSpaceLink.act(s, actorId, sharedLink));
  },
});

export async function ownSpaceFixtureLink(
  s: ProductHarness,
  actorId: string
): Promise<string> {
  const member = await deviceMemberIdOf(s, actorId);
  const db = actorLocalSql(s, actorId);
  if (db === null || member === null)
    throw new Error('The person has no local identity');
  const rows = await db.query(sql<{ id: string }>`
    SELECT id FROM spaces WHERE (host_member_id = ${member} OR host_account_id = ${member})
      AND (stopped_at IS NULL AND ended_at IS NULL) AND deleted_at IS NULL
  `);
  if (rows.length !== 1) throw new Error('The fixture needs one own space');
  return `/space/${rows[0]?.id}`;
}

export async function ownSpaceShown(
  s: ProductHarness,
  actorId: string,
  link: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const ui = await actorUi(s, actorId);
  return (
    (await s.actors.get(actorId)?.currentPath()) === link &&
    (await ui.get(Handles.spaceClose).isVisible())
  );
}
