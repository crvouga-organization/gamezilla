import { useUnlockRun } from '@libs/permissions-client-ts/unlock-run';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { Href } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';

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
