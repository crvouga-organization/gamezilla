import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import type { SpaceViewerCan } from '@pkgs/space-ui-client-ts/visit';
import { useSpaceAccess } from './use-space-can';

export function useSpaceViewerCan(
  spaceId: string | (() => string)
): SpaceViewerCan & { readonly roleKnown: boolean } {
  const { can, roleKnown } = useSpaceAccess(spaceId);
  const chooseGame = can(PERMISSION.spacesSelectGame);
  const setUpGame = can(PERMISSION.gameSessionConfigure);
  const managePeople = can(PERMISSION.spacesManageMembers);
  return {
    get roleKnown() {
      return roleKnown();
    },
    get chooseGame() {
      return chooseGame();
    },
    get setUpGame() {
      return setUpGame();
    },
    get managePeople() {
      return managePeople();
    },
  };
}
