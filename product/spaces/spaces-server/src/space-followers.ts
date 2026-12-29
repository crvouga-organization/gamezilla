import sql, { join } from '@platform/sql-shared/sql';
import type {
  TopicFollowers,
  TopicFollowersCtx,
} from '@product/app-module-shared/server';
import {
  roomTopic,
  spaceOfRoomTopic,
} from '@product/spaces-shared/space-room-topic';

type FollowerRow = { readonly space_id: string; readonly user_id: string };

export async function spaceFollowers({
  db,
  topics,
}: TopicFollowersCtx): Promise<TopicFollowers> {
  const spaces = topics.flatMap((topic) => spaceOfRoomTopic(topic) ?? []);
  if (spaces.length === 0) return new Map();
  const ids = spaces.map((space) => sql`${space}`);
  const rows = await db.query(sql<FollowerRow>`
    SELECT space_id, user_id FROM spaces_users WHERE space_id IN (${join(ids)}) AND deleted_at IS NULL
    UNION
    SELECT id AS space_id, host_member_id AS user_id FROM spaces WHERE id IN (${join(ids)})
    UNION
    SELECT id AS space_id, host_account_id AS user_id FROM spaces WHERE id IN (${join(ids)})
  `);
  const bySpace = Map.groupBy(rows, (row) => row.space_id);
  return new Map(
    spaces.map((space) => [
      roomTopic(space),
      (bySpace.get(space) ?? [])
        .map((row) => row.user_id)
        .filter((person) => person.length > 0),
    ])
  );
}
