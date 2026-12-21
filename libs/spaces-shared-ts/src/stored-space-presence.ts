import type { SpacePresenceRole } from '@libs/permissions-shared-ts/permission-catalog';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  getRequestReadScope,
  type RequestReadScope,
  requestReadVersion,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';

import { spaceUserEntityId } from './participation-ids';
import { isSpaceHostActor } from './space-participation-policy';

type SpaceHostRow = {
  readonly host_id: string | null;
  readonly host_member_id: string | null;
  readonly host_account_id: string | null;
};

export type SpaceActor = {
  readonly memberId: string;
  readonly accountId: string | null;
  readonly deviceId: string;
};

function hostsSpace(row: SpaceHostRow, actor: SpaceActor): boolean {
  const hostId = row.host_id ?? '';
  return isSpaceHostActor({
    hostId,
    hostMemberId: row.host_member_id ?? row.host_account_id ?? hostId,
    hostAccountId: row.host_account_id,
    memberId: actor.memberId,
    accountId: actor.accountId,
    deviceId: actor.deviceId,
  });
}

type SpacePresenceRow = SpaceHostRow & {
  readonly visibility: string | null;
  readonly listed_id: string | null;
  readonly joined_id: string | null;
};

type SpaceMembershipSnapshotRow = SpacePresenceRow & {
  readonly space_id: string;
};

type SpaceMembershipCache = {
  readonly spacesVersion: number;
  readonly membersVersion: number;
  readonly bySpace: Map<string, Promise<readonly SpaceMembershipSnapshotRow[]>>;
};

const prefetchedMemberships = new WeakMap<
  RequestReadScope,
  SpaceMembershipCache
>();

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
  return fresh;
}

export function prefetchSpaceMemberships(
  db: Pick<SqlClient, 'query'>,
  spaceIds: readonly string[]
): Promise<void> {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return Promise.resolve();
  const cache = membershipCacheFor(scope);
  const missing = [...new Set(spaceIds)].filter(
    (id) => id.length > 0 && !cache.bySpace.has(id)
  );
  if (missing.length === 0) return Promise.resolve();
  const pending = db.query(sql<SpaceMembershipSnapshotRow>`
    SELECT s.id AS space_id, s.host_id, s.host_member_id, s.host_account_id, s.visibility,
      su.id AS listed_id, CASE WHEN su.joined = ${true} THEN su.id END AS joined_id
    FROM spaces AS s
    LEFT JOIN spaces_users AS su
      ON su.space_id = s.id
      AND su.deleted_at IS NULL
    WHERE s.id IN (${join(missing.map((id) => sql`${id}`))})
      AND s.deleted_at IS NULL
      AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
  `);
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
    }
  );
}

export async function readSpaceMembership(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<SpacePresenceRow | undefined> {
  const scope = getRequestReadScope(db);
  if (scope !== undefined) {
    const cached = membershipCacheFor(scope).bySpace.get(spaceId);
    if (cached !== undefined) {
      const rows = await cached.catch(() => null);
      if (rows !== null) return presenceRowFromSnapshot(rows, spaceId, actor);
    }
  }
  const rows = await db.query(sql<SpacePresenceRow>`
    SELECT s.host_id, s.host_member_id, s.host_account_id, s.visibility,
      su.id AS listed_id, CASE WHEN su.joined = ${true} THEN su.id END AS joined_id
    FROM spaces AS s
    LEFT JOIN spaces_users AS su
      ON su.id = ${spaceUserEntityId(spaceId, actor.memberId)}
      AND su.deleted_at IS NULL
    WHERE s.id = ${spaceId}
      AND s.deleted_at IS NULL
      AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
    LIMIT 1
  `);
  return rows[0];
}

export function membershipRole(
  row: SpacePresenceRow | undefined,
  actor: SpaceActor
): SpacePresenceRole | null {
  if (row === undefined || (row.host_id ?? '').length === 0) return null;
  if (hostsSpace(row, actor)) return 'host';
  return row.joined_id !== null && row.joined_id !== undefined ? 'guest' : null;
}

export async function storedSpacePresence(
  db: Pick<SqlClient, 'query'>,
  spaceId: string,
  actor: SpaceActor
): Promise<SpacePresenceRole | null> {
  return membershipRole(await readSpaceMembership(db, spaceId, actor), actor);
}
