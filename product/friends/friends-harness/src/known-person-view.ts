import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorLocalSql } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { actorUsername } from '@product/test-world-harness/run-scope';
import { presentValue } from './present-value';

export async function showKnownPerson(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<boolean> {
  await actorUi(s, actorId);
  const rows = await actorLocalSql(s, actorId)?.query(
    sql<{
      readonly id: string;
    }>`SELECT id FROM profile WHERE username = ${actorUsername(s, username)} ORDER BY id ASC LIMIT 1`
  );
  const id = rows?.[0]?.id;
  if (id === undefined) return false;
  const actor = presentValue(s.actors.get(actorId), 's.actors.get(actorId)');
  const path = `/profile/user/${id}`;
  if ((await actor.currentPath()) !== path) await actor.openLink(path);
  await bringToFront(s, actorId);
  return true;
}

export async function expectPersonScreen(
  s: ProductHarness,
  actorId: string,
  username: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  await ui
    .get(Handles.friendUserUsername)
    .expect.text(`@${actorUsername(s, username)}`, { timeoutMs: 10_000 });
}
