import { useMyDeviceId, useMyId } from '@product/auth-client/use-current-user';
import { useSyncedProfiles } from '@product/profile-client/use-synced-profiles';
import { resolveSpaceHostProfileId } from '@product/spaces-shared/resolve-space-host-profile-id';
import { type Accessor, createMemo } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { SpaceField, useSpaceColumns } from './use-space-column';

export type SpaceHostMembershipDisplay = {
  readonly deviceId: string;
  readonly membershipId: string;
  readonly profileId: string;
  readonly deviceLabel: string | null;
};

export function useSpaceHostMembershipDisplay(
  spaceId: string | Accessor<string>
): Accessor<SpaceHostMembershipDisplay | null> {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const resolveId = (): string =>
    typeof spaceId === 'function' ? spaceId() : spaceId;
  return useHostMembership(useSpaceColumns(spaceId), () => {
    if (localSoloSpaces === null) return false;
    return !localSoloSpaces.ready() || localSoloSpaces.isLocal(resolveId());
  });
}

export function useHostMembership(
  space: ReturnType<typeof useSpaceColumns>,
  skipProfileSync?: Accessor<boolean>
): Accessor<SpaceHostMembershipDisplay | null> {
  const hostMemberId = space.column(SpaceField.hostMemberId);
  const hostAccountId = space.column(SpaceField.hostAccountId);
  const hostId = space.column(SpaceField.hostId);
  const myDeviceId = useMyDeviceId();
  const myId = useMyId();
  const host = createMemo(() => {
    if (space.isLoading()) return null;
    const deviceColumn = hostId();
    let profileId = resolveSpaceHostProfileId(hostMemberId(), hostAccountId());
    if (
      profileId === null &&
      deviceColumn !== null &&
      deviceColumn.length > 0 &&
      deviceColumn === myDeviceId() &&
      myId().length > 0
    ) {
      profileId = myId();
    }
    if (profileId === null) return null;
    return {
      deviceId: profileId,
      membershipId: profileId,
      profileId,
      deviceLabel: null,
    };
  });
  useSyncedProfiles(() => {
    if (skipProfileSync?.() === true) return [];
    const id = host()?.profileId;
    return id === undefined ? [] : [id];
  });
  return host;
}
