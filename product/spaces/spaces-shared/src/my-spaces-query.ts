import sql, { join } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';

import { friendIdsForMemberIncludingTombstonesSql } from './actor-visible-spaces-sql';
import { spaceThemeHostSql } from './space-queries';

export const LIVE_SPACES_KNOWN = 'live-spaces-known';

const LIVE_ONLY: Bookmark = {
  mark: LIVE_SPACES_KNOWN,
  open: [],
  changedBehind: false,
};

export function onlyLiveSql(bookmark: Bookmark | undefined) {
  return bookmark === undefined
    ? sql``
    : sql`AND s.stopped_at IS NULL AND s.ended_at IS NULL`;
}

function believedLiveSql(actor: string, ids: readonly string[]) {
  if (ids.length === 0) return sql``;
  return sql`
        UNION
        SELECT s.id FROM spaces AS s
        WHERE s.id IN (${join([...ids])}) AND ${actor} IN (s.host_member_id, s.host_account_id)
        UNION
        SELECT su.space_id AS id FROM spaces_users AS su
        WHERE su.user_id = ${actor} AND su.space_id IN (${join([...ids])})
        UNION
        SELECT s.id FROM spaces AS s
        INNER JOIN friends AS fb ON fb.friend_id IN (s.host_account_id, s.host_member_id)
        WHERE s.id IN (${join([...ids])})`;
}

function visibleSpacesSql(
  actor: string,
  bookmark: Bookmark | undefined,
  idsOnly = false
) {
  const ids = bookmark?.open ?? [];
  const among = bookmark?.changedBehind === true ? undefined : bookmark;
  return sql`
      WITH friends AS (
        ${friendIdsForMemberIncludingTombstonesSql(actor)}
      ),
      visible AS (
        SELECT s.id FROM spaces AS s WHERE s.host_member_id = ${actor} ${onlyLiveSql(among)}
        UNION
        SELECT s.id FROM spaces AS s WHERE s.host_account_id = ${actor} ${onlyLiveSql(among)}
        UNION
        SELECT s.id FROM spaces_users AS su INNER JOIN spaces AS s ON s.id = su.space_id
        WHERE su.user_id = ${actor} ${onlyLiveSql(among)}
        UNION
        SELECT s.id FROM spaces AS s INNER JOIN friends AS fa ON s.host_account_id = fa.friend_id ${onlyLiveSql(among)}
        UNION
        SELECT s.id FROM spaces AS s INNER JOIN friends AS fm ON s.host_member_id = fm.friend_id ${onlyLiveSql(among)}
        ${among === undefined ? sql`` : believedLiveSql(actor, ids)}
      )
      SELECT s.id ${
        idsOnly
          ? sql``
          : sql`, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility, s.discoverable,
        s.host_account_id, s.host_member_id, s.deleted_at, ${spaceThemeHostSql(actor)}`
      }
      FROM visible
      JOIN spaces AS s ON s.id = visible.id
      ORDER BY CASE WHEN (s.stopped_at IS NULL AND s.ended_at IS NULL) THEN 0
        ${ids.length === 0 ? sql`` : sql`WHEN s.id IN (${join([...ids])}) THEN 1`}
        WHEN s.host_member_id IS NULL AND s.host_account_id IS NULL THEN 2 ELSE 3 END, s.id`;
}

export const mySpaces = defineQuery({
  name: 'mySpaces',
  changesWith: 'followed',
  heldByNewOwner: true,
  limit: 200,
  bookmark: {
    next: () => LIVE_SPACES_KNOWN,
    async open({ db, env }) {
      const live = await db.query(
        visibleSpacesSql(env.actorId, LIVE_ONLY, true)
      );
      return live.map((space) => String(space['id']));
    },
  },
  async run({ db, env, bookmark }) {
    return { spaces: await db.query(visibleSpacesSql(env.actorId, bookmark)) };
  },
});
