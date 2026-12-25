import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import type { MultiplayerSearchYou } from './multiplayer-waiting';

export function searchYou(profileId: () => string): MultiplayerSearchYou {
  return {
    avatar: <UserProfileAvatar profileId={profileId()} purpose="player" />,
    name: <UserUsername profileId={profileId()} withAt={false} />,
  };
}
