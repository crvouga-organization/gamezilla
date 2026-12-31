import { deferredComponent } from '@platform/async-client/deferred-component';

import { NoFriendRequests } from './no-friend-requests';

export const DeferredFriendRequests = deferredComponent(
  () => import('./friend-requests-entry'),
  'FriendRequestsEntry',
  { fallback: () => <NoFriendRequests loading /> }
);
