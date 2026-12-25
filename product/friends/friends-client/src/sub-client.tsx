import { deferredComponent } from '@platform/async-client/deferred-component';
import { defineSubClient } from '@product/app-module-client/client';
import SessionProvider from './session-provider';

const ProfileFriendsScreen = deferredComponent(
  () => import('./profile-friends')
);
const FriendUserScreen = deferredComponent(() => import('./friend-user'));

export const FRIENDS_CLIENT = defineSubClient({
  name: 'friends',
  routes: [
    {
      path: '/profile/friends',
      component: ProfileFriendsScreen,
    },
    {
      path: '/profile/user/:userId',
      component: FriendUserScreen,
    },
  ],
  session: SessionProvider,
});
