import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@platform/sql-client-shared/statement-cache';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { friendIdsForMemberIncludingTombstonesSql } from '@product/spaces-shared/actor-visible-spaces-sql';
import { spaceUserEntityId } from '@product/spaces-shared/participation-ids';
import {
  spaceByLink,
  spaceThemeHostSql,
} from '@product/spaces-shared/space-queries';
import {
  type SpaceActor,
  type SpacePresenceRow,
  spaceMembershipReaders,
} from '@product/spaces-shared/stored-space-presence';

type SpaceMembershipSnapshotRow = SpacePresenceRow & {
  readonly space_id: string;
};

type QueryLikeDb = {
  readonly query: (query: Sql<unknown>) => Promise<Record<string, unknown>[]>;
};

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function toSnapshotRow(
  row: Record<string, unknown>
): SpaceMembershipSnapshotRow | null {
  const spaceId = row['space_id'];
  if (typeof spaceId !== 'string') return null;
  const departures = row['departures'];
  return {
    space_id: spaceId,
    host_id: nullableString(row['host_id']),
    host_member_id: nullableString(row['host_member_id']),
    host_account_id: nullableString(row['host_account_id']),
    visibility: nullableString(row['visibility']),
    listed_id: nullableString(row['listed_id']),
    joined_id: nullableString(row['joined_id']),
    departures: typeof departures === 'number' ? departures : null,
  };
}

type SpaceMembershipCache = {
  readonly spacesVersion: number;
  readonly membersVersion: number;
  readonly bySpace: Map<string, Promise<readonly SpaceMembershipSnapshotRow[]>>;
};

const prefetchedMemberships = new WeakMap<
  RequestReadScope,
  SpaceMembershipCache
>();

function presenceRowFromSnapshot(
  rows: readonly SpaceMembershipSnapshotRow[],
  spaceId: string,
  actor: SpaceActor
): SpacePresenceRow | undefined {
  const first = rows[0];
  if (first === undefined) return undefined;
  const expectedListedId = spaceUserEntityId(spaceId, actor.memberId);
  return (
    rows.find((row) => row.listed_id === expectedListedId) ?? {
      host_id: first.host_id,
      host_member_id: first.host_member_id,
      host_account_id: first.host_account_id,
      visibility: first.visibility,
      listed_id: null,
      joined_id: null,
      departures: null,
    }
  );
}

function membershipCacheFor(scope: RequestReadScope): SpaceMembershipCache {
  const spacesVersion = requestReadVersion(scope, 'spaces');
  const membersVersion = requestReadVersion(scope, 'spaces_users');
  const existing = prefetchedMemberships.get(scope);
  if (
    existing !== undefined &&
    existing.spacesVersion === spacesVersion &&
    existing.membersVersion === membersVersion
  ) {
    return existing;
  }
  const fresh: SpaceMembershipCache = {
    spacesVersion,
    membersVersion,
    bySpace: new Map(),
  };
  prefetchedMemberships.set(scope, fresh);
  spaceMembershipReaders.set(scope, (spaceId, actor) => {
    if (
      requestReadVersion(scope, 'spaces') !== fresh.spacesVersion ||
      requestReadVersion(scope, 'spaces_users') !== fresh.membersVersion
    ) {
      return undefined;
    }
    const entry = fresh.bySpace.get(spaceId);
    if (entry === undefined) return undefined;
    return entry.then(
      (rows) => presenceRowFromSnapshot(rows, spaceId, actor),
      () => null
    );
  });
  return fresh;
}

export function prefetchSpaceMemberships(
  db: QueryLikeDb,
  spaceIds: readonly string[]
): Promise<void> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return Promise.resolve();
  const cache = membershipCacheFor(scope);
  const missing = [...new Set(spaceIds)].filter(
    (id) => id.length > 0 && !cache.bySpace.has(id)
  );
  if (missing.length === 0) return Promise.resolve();
  const pending = db
    .query(sql`
      SELECT s.id AS space_id, s.host_id, s.host_member_id, s.host_account_id, s.visibility,
        su.id AS listed_id, CASE WHEN su.joined = ${true} THEN su.id END AS joined_id,
        su.participation_revision AS departures
      FROM spaces AS s
      LEFT JOIN spaces_users AS su
        ON su.space_id = s.id
        AND su.deleted_at IS NULL
      WHERE s.id IN (${join(missing.map((id) => sql`${id}`))})
        AND s.deleted_at IS NULL
        AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
    `)
    .then((rows) =>
      rows.flatMap((row) => {
        const parsed = toSnapshotRow(row);
        return parsed === null ? [] : [parsed];
      })
    );
  for (const spaceId of missing) {
    const entry = pending.then((rows) =>
      rows.filter((row) => row.space_id === spaceId)
    );
    void entry.catch(() => {
      if (cache.bySpace.get(spaceId) === entry) cache.bySpace.delete(spaceId);
    });
    cache.bySpace.set(spaceId, entry);
  }
  return pending.then(
    () => undefined,
    () => undefined
  );
}

export const serverSpaceByLink: typeof spaceByLink = {
  ...spaceByLink,
  async run(ctx, { spaceId }) {
    const actor = ctx.env.actorId;
    const rows = await ctx.db.query(sql`
      WITH friends AS (
        ${friendIdsForMemberIncludingTombstonesSql(actor)}
      )
      SELECT
        s.id, s.title, s.host_id, s.created_at, s.stopped_at, s.ended_at, s.visibility,
        s.host_account_id, s.host_member_id, s.deleted_at, ${spaceThemeHostSql(actor)}
      FROM spaces AS s
      WHERE s.id = ${spaceId}
        AND (
          s.visibility = 'public'
          OR s.host_member_id = ${actor}
          OR s.host_account_id = ${actor}
          OR EXISTS (
            SELECT 1 FROM spaces_users AS su
            WHERE su.space_id = s.id AND su.user_id = ${actor}
          )
          OR EXISTS (
            SELECT 1 FROM friends AS f
            WHERE f.friend_id = s.host_account_id OR f.friend_id = s.host_member_id
          )
          OR EXISTS (
            SELECT 1 FROM spaces_users AS su
            INNER JOIN friends AS f ON su.user_id = f.friend_id
            WHERE su.space_id = s.id
          )
        )
      ORDER BY s.id`);
    return { spaces: rows };
  },
};
