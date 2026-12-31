import sql, { join } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  believedLive,
  cameIntoSpaceSql,
  friendIdsForMemberSql,
  isToldEverything,
  onlyLiveSql,
} from './actor-visible-spaces-sql';
import { visibleHostSql } from './host-block-sql';
import { LIVE_SPACES_KNOWN } from './my-spaces-query';

const everyOwnSpaceSql = (actor: string) => sql`
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_member_id = ${actor}
        UNION
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_account_id = ${actor}
        UNION
        SELECT member.space_id FROM spaces_users AS member WHERE member.user_id = ${actor}`;

function ownBelievedLiveSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`
        UNION
        SELECT s.id AS space_id FROM spaces AS s
        WHERE s.id IN (${join([...ids])}) AND ${actor} IN (s.host_member_id, s.host_account_id)
        UNION
        SELECT member.space_id FROM spaces_users AS member
        WHERE member.space_id IN (${join([...ids])}) AND member.user_id = ${actor}`;
}

function mySpaceIdsSql(actor: string, bookmark: Bookmark | undefined) {
  if (isToldEverything(bookmark)) return everyOwnSpaceSql(actor);
  return sql`
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_member_id = ${actor} ${onlyLiveSql(bookmark)}
        UNION
        SELECT s.id AS space_id FROM spaces AS s WHERE s.host_account_id = ${actor} ${onlyLiveSql(bookmark)}
        UNION
        SELECT s.id AS space_id FROM spaces_users AS member INNER JOIN spaces AS s ON s.id = member.space_id
        WHERE member.user_id = ${actor} ${onlyLiveSql(bookmark)}
        ${ownBelievedLiveSql(actor, believedLive(bookmark))}`;
}

export const mySpaceUsers = defineQuery({
  hydrates: ['spaces_users'],
  name: 'mySpaceUsers',
  changesWith: 'followed',
  bringsOthers: {
    spaces_users: (seat, { actorId }) => seat['user_id'] === actorId,
  },
  heldByNewOwner: true,
  bookmark: {
    next: () => LIVE_SPACES_KNOWN,
    async open({ db, env }) {
      const live = await db.query(sql`
      WITH mine AS (${everyOwnSpaceSql(env.actorId)})
      SELECT s.id
      FROM mine
      JOIN spaces AS s ON s.id = mine.space_id
      WHERE s.stopped_at IS NULL AND s.ended_at IS NULL AND ${visibleHostSql(env.actorId)}
      ORDER BY s.id`);
      return live.map((space) => String(space['id']));
    },
  },
  async run({ db, env, bookmark }) {
    const visibleMember = sql`${visibleHostSql(env.actorId)}
          AND NOT EXISTS (SELECT 1 FROM friends_blocks b WHERE b.deleted_at IS NULL AND (
            (b.blocker_id = ${env.actorId} AND b.blocked_id = su.user_id)
            OR (b.blocked_id = ${env.actorId} AND b.blocker_id = su.user_id)))`;
    const rows = await db.query(sql`
      WITH mine AS (${mySpaceIdsSql(env.actorId, bookmark)}),
      friends AS (${friendIdsForMemberSql(env.actorId)}),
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
        JOIN spaces AS s ON s.id = mine.space_id
        WHERE ${visibleMember}
        UNION
        SELECT
          su.id,
          su.space_id,
          su.user_id,
          su.created_at,
          su.created_by_account_id,
          su.joined,
          su.participation_revision,
          su.deleted_at
        FROM spaces_users AS su
        JOIN spaces AS s ON s.id = su.space_id
        WHERE su.user_id IN (SELECT friend_id FROM friends)
          AND s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL
          AND ${visibleMember} AND ${cameIntoSpaceSql()}
      )
      SELECT * FROM members
      ORDER BY ${bookmark?.changedBehind === true ? sql`CASE WHEN user_id IS NULL THEN 0 ELSE 1 END,` : sql``}
        created_at DESC NULLS LAST, id
`);
    return { spaces_users: rows };
  },
});
