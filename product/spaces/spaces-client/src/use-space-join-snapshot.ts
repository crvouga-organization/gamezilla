import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type {
  SpaceJoinLocalRow,
  SpaceJoinSnapshot,
} from '@product/spaces-shared/resolve-space-join-snapshot';
import { resolveSpaceJoinSnapshot } from '@product/spaces-shared/resolve-space-join-snapshot';
import { type Accessor, createMemo, createUniqueId } from 'solid-js';
import { useSpacePresence } from './public-use-space-presence';
import { useIsFriendOfHostLocal } from './use-is-friend-of-host-local';
import { useHasSpaceUserLocal } from './use-space-join-access-flags';

function useSpaceMayStillAppear(
  spaceId: Accessor<string>,
  linkAnswered: Accessor<boolean>
): Accessor<boolean> {
  const sharedWithNobody = createUniqueId();
  const readSinceAnswered = createQuery(
    () => sql<{ readonly answered_for: string }>`
      SELECT ${linkAnswered() ? sharedWithNobody : ''} AS answered_for
      FROM spaces
      WHERE id = ${spaceId()}
    `
  );
  return () =>
    readSinceAnswered.isLoading() || readSinceAnswered.rows().length > 0;
}

export function useSpaceJoinSnapshot(
  spaceId: string | Accessor<string>,
  linkAnswered: Accessor<boolean>
): Accessor<SpaceJoinSnapshot> {
  const engine = useSyncEngine();
  const resolveId = (): string =>
    typeof spaceId === 'string' ? spaceId : spaceId();
  const viewerMemberId = useMyId();
  const presence = useSpacePresence(spaceId);
  const query = createQuery(
    () => sql<SpaceJoinLocalRow>`
      SELECT host_id, host_member_id, host_account_id,
        COALESCE(stopped_at, ended_at) AS stopped_at, visibility,
        deleted_at
      FROM spaces
      WHERE id = ${resolveId()}
    `
  );
  const row = createMemo(() => query.rows()[0] ?? null);
  const mayStillAppear = useSpaceMayStillAppear(resolveId, linkAnswered);
  const hostAccountId = createMemo(() => row()?.host_account_id ?? null);
  const hostMemberId = createMemo(() => row()?.host_member_id ?? null);
  const hasSpaceUser = useHasSpaceUserLocal(spaceId, viewerMemberId);
  const isFriendOfHost = useIsFriendOfHostLocal(
    hostAccountId,
    hostMemberId,
    viewerMemberId
  );
  const mayJoin = useCan(PERMISSION.spacesJoin, () => {
    const current = presence();
    return {
      spacePresence: current.status === 'loading' ? null : current.role,
      spaceAdmission: {
        visibility: row()?.visibility ?? 'private',
        listed: hasSpaceUser.has(),
        friendOfHost: isFriendOfHost.isFriend(),
      },
    };
  });

  return createMemo(() =>
    resolveSpaceJoinSnapshot({
      enabled: resolveId().length > 0,
      rowLoading:
        query.isLoading() ||
        hasSpaceUser.isLoading() ||
        isFriendOfHost.isLoading() ||
        (row() === null && mayStillAppear()),
      row: row(),
      linkAnswered: linkAnswered(),
      online: engine.status().online,
      mayJoin: mayJoin(),
    })
  );
}
