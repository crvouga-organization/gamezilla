import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { type Accessor, createMemo } from 'solid-js';
import type { FriendLiveSpace } from './use-friend-live-space';
import { useOnlineSpaceIds } from './use-online-space-ids';

type LiveHostRow = {
  readonly id: string;
  readonly host_account_id: string | null;
  readonly host_member_id: string | null;
};

type LiveSeatRow = {
  readonly space_id: string;
  readonly user_id: string;
};

export type LiveSpacesByPerson = {
  readonly byPerson: Accessor<ReadonlyMap<string, FriendLiveSpace>>;
  readonly isLoading: Accessor<boolean>;
};

function buildLiveSpacesByPerson(
  hostRows: readonly LiveHostRow[],
  seatRows: readonly LiveSeatRow[],
  allowed: ReadonlySet<string>
): ReadonlyMap<string, FriendLiveSpace> {
  const spaces = new Map<string, FriendLiveSpace>();
  for (const row of hostRows) {
    if (!allowed.has(row.id)) continue;
    for (const id of [row.host_account_id, row.host_member_id]) {
      if (id !== null && !spaces.has(id)) {
        spaces.set(id, { spaceId: row.id, hosting: true });
      }
    }
  }
  for (const row of seatRows) {
    if (allowed.has(row.space_id) && !spaces.has(row.user_id)) {
      spaces.set(row.user_id, { spaceId: row.space_id, hosting: false });
    }
  }
  return spaces;
}

export function useLiveSpacesByPerson(): LiveSpacesByPerson {
  const hosts = createQuery(
    () => sql<LiveHostRow>`
      SELECT id, host_account_id, host_member_id
      FROM spaces
      WHERE (stopped_at IS NULL AND ended_at IS NULL) AND deleted_at IS NULL
      ORDER BY created_at DESC
    `
  );
  const seats = createQuery(
    () => sql<LiveSeatRow>`
      SELECT space_id, user_id
      FROM spaces_users
      WHERE deleted_at IS NULL
        AND joined = ${true}
        AND space_id IN (
          SELECT id FROM spaces WHERE (stopped_at IS NULL AND ended_at IS NULL) AND deleted_at IS NULL
        )
    `
  );
  const candidateIds = createMemo(() => [
    ...hosts.rows().map((row) => row.id),
    ...seats.rows().map((row) => row.space_id),
  ]);
  const sourcesLoading = createMemo(
    () => hosts.isLoading() || seats.isLoading()
  );
  const online = useOnlineSpaceIds(candidateIds, sourcesLoading);
  const byPerson = createMemo(() =>
    buildLiveSpacesByPerson(hosts.rows(), seats.rows(), online.onlineIds())
  );
  const isLoading = createMemo(() => sourcesLoading() || online.isLoading());
  return { byPerson, isLoading };
}
