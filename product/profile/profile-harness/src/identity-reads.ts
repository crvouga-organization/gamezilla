import sql from '@platform/sql-shared/sql';
import { moderationAlias as standInName } from '@product/moderation-shared/alias';
import { usernameText } from '@product/moderation-shared/display';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  deviceMemberIdOf,
} from '@product/test-world-harness/identity';
import { backToProfileTab } from './profile-actions';

export async function profileIdOf(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return (await deviceMemberIdOf(s, actorId)) || null;
}

export async function standInNameOf(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const id = await profileIdOf(s, actorId);
  return id === null ? null : standInName(id);
}

export async function standInNoticeShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  try {
    const ui = await actorUi(s, actorId);
    await backToProfileTab(ui);
    return await ui.get(Handles.profileStandInNotice).isVisible();
  } catch {
    return false;
  }
}

export async function nameEveryoneSeesOf(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const id = await profileIdOf(s, actorId);
  if (id === null) return null;
  const rows = await s.harness.serverSql.sqlClient.query(sql<{
    readonly username: string;
  }>`
    SELECT username FROM profile WHERE id = ${id} AND deleted_at IS NULL`);
  const username = rows[0]?.username;
  if (username === undefined) return null;
  return usernameText(s.harness.teamRules.moderation.current(), username, id);
}

export async function localNameOf(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const id = await profileIdOf(s, actorId);
  const local = actorLocalSql(s, actorId);
  if (id === null || local === null) return null;
  const rows = await local.query(sql<{ readonly username: string }>`
    SELECT username FROM profile WHERE id = ${id} AND deleted_at IS NULL`);
  const username = rows[0]?.username;
  if (username === undefined) return null;
  return usernameText(s.harness.teamRules.moderation.current(), username, id);
}
