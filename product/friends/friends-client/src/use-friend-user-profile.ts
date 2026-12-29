import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { usernameLabel } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import {
  markWritten,
  type UserWritten,
} from '@product/moderation-shared/user-written';
import { useMyProfileId } from '@product/profile-client/public-use-my-profile-id';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { type Accessor, createEffect, createMemo } from 'solid-js';

export function readRouteParam(value: string | string[] | undefined): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

function useRedirectFromOwnProfile(
  userId: Accessor<string>,
  router: ReturnType<typeof useRouter>,
  myProfileId: ReturnType<typeof useMyProfileId>
): void {
  createEffect(
    () => myProfileId() !== null && userId() === myProfileId(),
    (isMine) => {
      if (isMine) router.replace('/profile');
    }
  );
}

type StoredProfile = {
  id: string;
  username: UserWritten<'username'> | null;
  avatar_config: string | null;
  deleted_at: string | null;
};

function useStoredProfile(
  userId: Accessor<string>,
  answered: Accessor<boolean>
) {
  const query = createQuery(
    () =>
      sql<StoredProfile>`SELECT id, username, avatar_config, deleted_at FROM profile WHERE id = ${userId()}`
  );
  const readAfterAnswer = createQuery(
    () =>
      sql<{
        id: string;
      }>`SELECT id FROM profile WHERE id = ${answered() ? userId() : ''}`
  );
  const row = createMemo(() => {
    const stored = query.rows()[0];
    return stored?.deleted_at == null ? (stored ?? null) : null;
  });
  const deleted = () =>
    answered() && !query.isLoading() && query.rows()[0]?.deleted_at != null;
  const missing = () =>
    answered() &&
    !query.isLoading() &&
    row() === null &&
    !readAfterAnswer.isLoading() &&
    readAfterAnswer.rows().length === 0;
  return { row, deleted, missing };
}

export function useFriendUserProfile(userId: Accessor<string>): {
  readonly profile: Accessor<FriendProfile>;
  readonly refreshProfile: () => void;
  readonly unavailable: Accessor<boolean>;
  readonly deleted: Accessor<boolean>;
  readonly loading: Accessor<boolean>;
  readonly unreachable: Accessor<boolean>;
} {
  const router = useRouter();
  const myProfileId = useMyProfileId();
  const engine = useSyncEngine();
  const answered = useSyncedProfiles(() => {
    const id = userId();
    return id ? [id] : [];
  });
  const local = useStoredProfile(userId, answered);
  const profile = createMemo<FriendProfile>(() => ({
    userId: userId(),
    username: local.row()?.username ?? markWritten('username', ''),
    avatarConfig: local.row()?.avatar_config ?? null,
  }));
  useRedirectFromOwnProfile(userId, router, myProfileId);

  const refreshProfile = () => {
    void engine.refreshQueries();
  };

  const unreachable = () =>
    !answered() &&
    local.row() === null &&
    (!engine.status().online || engine.status().lastError !== null);

  return {
    profile,
    unavailable: local.missing,
    deleted: local.deleted,
    loading: () =>
      local.row() === null &&
      !unreachable() &&
      !local.deleted() &&
      !local.missing(),
    unreachable,
    refreshProfile,
  };
}

export function friendUserBreadcrumbName(
  moderation: AppModeration,
  profile: FriendProfile,
  userId: string
): string {
  const label = usernameLabel(moderation, profile.username, userId);
  return label.length > 0 ? label : userId.slice(0, 8);
}
