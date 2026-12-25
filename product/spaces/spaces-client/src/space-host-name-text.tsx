import { UserUsername } from '@libs/profile-client-ts/user-username';
import type { JSX } from '@solidjs/web';

import { useSpaceHostMembershipDisplay } from './use-space-host-membership-display';

export type SpaceHostNameTextProps = {
  spaceId: string;
};

export function SpaceHostNameText(props: SpaceHostNameTextProps): JSX.Element {
  const host = useSpaceHostMembershipDisplay(() => props.spaceId);
  return (
    <UserUsername
      profileId={host()?.profileId ?? null}
      withAt={false}
      purpose="author"
    />
  );
}
