import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import type { MultiplayerSearchYou } from './multiplayer-waiting';

export function searchYou(profileId: () => string): MultiplayerSearchYou {
  return {
    avatar: <UserProfileAvatar profileId={profileId()} purpose="player" />,
    name: <UserUsername profileId={profileId()} withAt={false} />,
  };
}
