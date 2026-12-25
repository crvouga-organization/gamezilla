import { deferredComponent } from '@platform/async-client/deferred-component';

import { FriendsCountPlaceholder } from './friends-count-placeholder';

export const DeferredFriendsCount = deferredComponent(
  () => import('./profile-friends-stats-view'),
  'ProfileFriendsCount',
  { fallback: () => <FriendsCountPlaceholder /> }
);
