import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { SpaceViewerCan } from '@product/space-ui-client/visit';
import { useSpaceAccess } from './use-space-can';

export function useSpaceViewerCan(
  spaceId: string | (() => string)
): SpaceViewerCan & {
  readonly roleKnown: boolean;
  readonly showScreen: boolean;
} {
  const { can, roleKnown } = useSpaceAccess(spaceId);
  const chooseGame = can(PERMISSION.spacesSelectGame);
  const showScreen = can(PERMISSION.spacesShowScreen);
  const setUpGame = can(PERMISSION.gameSessionConfigure);
  const managePeople = can(PERMISSION.spacesManageMembers);
  return {
    get roleKnown() {
      return roleKnown();
    },
    get chooseGame() {
      return chooseGame();
    },
    get showScreen() {
      return showScreen();
    },
    get setUpGame() {
      return setUpGame();
    },
    get managePeople() {
      return managePeople();
    },
  };
}
