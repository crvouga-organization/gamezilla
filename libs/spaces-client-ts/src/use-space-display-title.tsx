import { useMyDeviceId, useMyId } from '@libs/auth-client-ts/use-current-user';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import {
  spaceTitleText,
  usernameText,
} from '@libs/moderation-shared-ts/display';
import { useProfileRow } from '@libs/profile-client-ts/public-use-profile-row';
import { resolveSpaceFallbackTitleParts } from '@libs/spaces-shared-ts/resolve-space-fallback-title-parts';
import { resolveSpaceTitleUsername } from '@libs/spaces-shared-ts/resolve-space-title-username';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { type Accessor, createMemo } from 'solid-js';
import { SpaceField, useSpaceColumns } from './use-space-column';
import { useHostMembership } from './use-space-host-membership-display';

export type SpaceTitleRead = {
  readonly known: Accessor<string | null>;
  readonly isLoading: Accessor<boolean>;
};

export function useSpaceDisplayTitle(
  spaceId: string | Accessor<string>
): Accessor<string> {
  return useSpaceIdentity(spaceId).title;
}

export function useSpaceIdentity(spaceId: string | Accessor<string>) {
  const { t } = useLingui();
  const read = useSpaceTitleRead(spaceId);
  const title = createMemo(() => {
    const known = read.known();
    if (known !== null) return known;
    return read.space.isLoading() ? '' : t`Space`;
  });
  return { title, space: read.space, host: read.host, hostRow: read.hostRow };
}

export function useKnownSpaceTitle(
  spaceId: string | Accessor<string>
): Accessor<string | null> {
  return useSpaceTitleRead(spaceId).known;
}

function useSpaceTitleRead(spaceId: string | Accessor<string>) {
  const { t } = useLingui();
  const resolvedSpaceId = (): string =>
    typeof spaceId === 'function' ? spaceId() : spaceId;
  const space = useSpaceColumns(spaceId);
  const host = useHostMembership(space);
  const hostProfileId = createMemo(() => {
    const id = host()?.profileId;
    return id !== undefined && id.length > 0 ? id : null;
  });
  const myId = useMyId();
  const myDeviceId = useMyDeviceId();
  const hostId = space.column(SpaceField.hostId);
  const hostRow = useProfileRow(hostProfileId);
  const myRow = useProfileRow(() => (myId().length > 0 ? myId() : null));
  const moderation = useModeration();
  const hostUsername = createMemo(() => {
    const id = hostProfileId();
    return id === null
      ? null
      : usernameText(moderation(), hostRow.row()?.username, id);
  });
  const myUsername = createMemo(() =>
    myId().length > 0
      ? usernameText(moderation(), myRow.row()?.username, myId())
      : null
  );

  const known = createMemo(() => {
    const title = spaceTitleText(
      moderation(),
      space.title(),
      resolvedSpaceId()
    );
    if (title !== null && title.length > 0) {
      return title;
    }
    const parts = resolveSpaceFallbackTitleParts(
      resolveSpaceTitleUsername({
        hostUsername: hostUsername(),
        myUsername: myUsername(),
        hostProfileId: hostProfileId() ?? '',
        myId: myId(),
        hostId: hostId(),
        myDeviceId: myDeviceId(),
      })
    );
    if (parts.kind === 'host') {
      return t`${parts.hostName}’s space`;
    }
    return null;
  });
  return { known, host, space, hostRow };
}
