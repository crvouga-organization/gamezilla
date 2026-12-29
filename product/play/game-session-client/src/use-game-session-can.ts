import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useCan } from '@product/permissions-client/use-can';
import type { AppPermission } from '@product/permissions-shared/permission-catalog';
import { useSpacePermissionScope } from '@product/spaces-client/use-space-can';
import type { Accessor } from 'solid-js';

export function useGameSessionCan(
  spaceId: Accessor<string>,
  game: Accessor<Pick<GameSession, 'creator'> | null>,
  permission: AppPermission
): Accessor<boolean> {
  const { scope } = useSpacePermissionScope(spaceId);
  return useCan(permission, () => ({
    ...scope(),
    gameSessionCreatorId: game()?.creator ?? '',
  }));
}
