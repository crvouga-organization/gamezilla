import { useUnlockRun } from '@product/permissions-client/unlock-run';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';

import type { FriendsProfileRouteValue } from './friends-profile-routes';
import { friendsProfilePath } from './friends-profile-routes';

export function useFriendsProfileNavigation() {
  const decision = useDecision(PERMISSION.friendsUse);
  const runUnlock = useUnlockRun();
  const router = useRouter();

  return (route: FriendsProfileRouteValue) => {
    if (!decision().allowed) {
      runUnlock(decision());
      return;
    }
    const href: Href = friendsProfilePath(route);
    router.push(href);
  };
}
