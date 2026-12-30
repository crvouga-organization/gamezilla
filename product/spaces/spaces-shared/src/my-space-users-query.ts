import sql, { join } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { LIVE_SPACES_KNOWN, onlyLiveSql } from './my-spaces-query';

function believedLiveSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`
        UNION
        SELECT s.id AS space_id FROM spaces AS s
        WHERE s.id IN (${join([...ids])}) AND ${actor} IN (s.host_member_id, s.host_account_id)
        UNION
        SELECT member.space_id FROM spaces_users AS member
        WHERE member.user_id = ${actor} AND member.space_id IN (${join([...ids])})`;
}

function mySpaceIdsSql(actor: string, bookmark: Bookmark | undefined) {
  if (bookmark === undefined || bookmark.changedBehind)
    return sql`
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_member_id = ${actor}
        UNION
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_account_id = ${actor}
        UNION
        SELECT member.space_id FROM spaces_users AS member WHERE member.user_id = ${actor}`;
  return sql`
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_member_id = ${actor} ${onlyLiveSql(bookmark)}
        UNION
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_account_id = ${actor} ${onlyLiveSql(bookmark)}
        UNION
        SELECT s.id AS space_id FROM spaces_users AS member INNER JOIN spaces AS s ON s.id = member.space_id
        WHERE member.user_id = ${actor} ${onlyLiveSql(bookmark)}
        ${believedLiveSql(actor, bookmark.open)}`;
}

export const mySpaceUsers = defineQuery({
  hydrates: ['spaces_users'],
  name: 'mySpaceUsers',
  changesWith: 'followed',
  heldByNewOwner: true,
  bookmark: {
    next: () => LIVE_SPACES_KNOWN,
    async open({ db, env }) {
      const live = await db.query(sql`
      WITH mine AS (${mySpaceIdsSql(env.actorId, undefined)})
      SELECT s.id
      FROM mine
      JOIN spaces AS s ON s.id = mine.space_id
      WHERE s.stopped_at IS NULL AND s.ended_at IS NULL
      ORDER BY s.id`);
      return live.map((space) => String(space['id']));
    },
  },
  async run({ db, env, bookmark }) {
    const rows = await db.query(sql`
      WITH mine AS (${mySpaceIdsSql(env.actorId, bookmark)}),
      members AS (
        SELECT
          su.id,
          su.space_id,
          su.user_id,
          su.created_at,
          su.created_by_account_id,
          su.joined,
          su.participation_revision,
          su.deleted_at
        FROM mine
        JOIN spaces_users AS su ON su.space_id = mine.space_id
      )
      SELECT * FROM members
      ORDER BY ${bookmark?.changedBehind === true ? sql`CASE WHEN user_id IS NULL THEN 0 ELSE 1 END,` : sql``}
        created_at DESC NULLS LAST, id
`);
    return { spaces_users: rows };
  },
});
