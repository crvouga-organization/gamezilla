import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import type { FramePeople } from './game-frame-view-types';

export const LIVE_PEOPLE: FramePeople = {
  name: (person, player) => (
    <UserUsername
      profileId={person}
      withAt={false}
      purpose={player ? 'player' : 'mention'}
    />
  ),
  avatar: (person, purpose) => (
    <UserProfileAvatar profileId={person} purpose={purpose} />
  ),
};
