import sql from '@pkgs/sql-root-shared-ts/sql';

import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { type Accessor, createMemo } from 'solid-js';
import { useOnlineSpaceIds } from './use-online-space-ids';

export type FriendLiveSpace = {
  readonly spaceId: string;
  readonly hosting: boolean;
};

type FriendLiveSpaceRow = {
  readonly id: string;
  readonly host_account_id: string | null;
  readonly host_member_id: string | null;
};

export type FriendLiveSpaceRead = {
  readonly live: Accessor<FriendLiveSpace | null>;
  readonly isLoading: Accessor<boolean>;
};

export function useFriendLiveSpace(
  friendUserId: string | Accessor<string>
): FriendLiveSpaceRead {
  const friend = (): string =>
    typeof friendUserId === 'string' ? friendUserId : friendUserId();
  const query = createQuery(() => {
    const id = friend();
    return sql<FriendLiveSpaceRow>`
      SELECT id, host_account_id, host_member_id
      FROM spaces
      WHERE (stopped_at IS NULL AND ended_at IS NULL)
        AND deleted_at IS NULL
        AND (
          host_account_id = ${id}
          OR host_member_id = ${id}
          OR id IN (
            SELECT space_id
            FROM spaces_users
            WHERE user_id = ${id} AND deleted_at IS NULL AND joined = ${true}
          )
        )
      ORDER BY created_at DESC, id ASC
    `;
  });
  const candidateIds = createMemo(() => query.rows().map((entry) => entry.id));
  const online = useOnlineSpaceIds(candidateIds, query.isLoading);
  const row = createMemo(
    () => query.rows().find((entry) => online.onlineIds().has(entry.id)) ?? null
  );
  const spaceId = createMemo(() => row()?.id ?? null);
  const hosting = createMemo(() => {
    const current = row();
    if (current === null) return false;
    return (
      current.host_account_id === friend() ||
      current.host_member_id === friend()
    );
  });
  const live = createMemo((): FriendLiveSpace | null => {
    const id = spaceId();
    return id === null ? null : { spaceId: id, hosting: hosting() };
  });
  const isLoading = createMemo(() => query.isLoading() || online.isLoading());
  return { live, isLoading };
}
