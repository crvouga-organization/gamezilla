import sql, { join } from '@platform/sql-shared/sql';
import type { Bookmark } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import { actorVisibleSpaceIdsSql } from './actor-visible-spaces-sql';
import { hostBlockJoinSql } from './host-block-sql';
import { spaceDetailsSql } from './space-queries';

export const LIVE_SPACES_KNOWN = 'live-spaces-known';

const LIVE_ONLY: Bookmark = {
  mark: LIVE_SPACES_KNOWN,
  open: [],
  changedBehind: false,
};

function visibleSpacesSql(
  actor: string,
  bookmark: Bookmark | undefined,
  idsOnly = false
) {
  const named = bookmark?.open ?? [];
  return sql`
      WITH visible AS (${actorVisibleSpaceIdsSql(actor, bookmark)})
      ${idsOnly ? sql`SELECT s.id FROM spaces AS s` : spaceDetailsSql()}
      JOIN visible ON s.id = visible.id ${hostBlockJoinSql(actor)} WHERE host_block.blocker_id IS NULL
      ORDER BY CASE WHEN (s.stopped_at IS NULL AND s.ended_at IS NULL) THEN 0
        ${named.length === 0 ? sql`` : sql`WHEN s.id IN (${join([...named])}) THEN 1`}
        WHEN s.host_member_id IS NULL AND s.host_account_id IS NULL THEN 2 ELSE 3 END,
        COALESCE(s.stopped_at, s.ended_at) DESC, s.created_at DESC NULLS LAST, s.id`;
}

export const mySpaces = defineQuery({
  hydrates: ['spaces'],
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
