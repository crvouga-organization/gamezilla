import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useCan } from '@product/permissions-client/use-can';
import type { AppPermission } from '@product/permissions-shared/permission-catalog';
import { useSpacePresence } from '@product/spaces-client/public-use-space-presence';
import type { Accessor } from 'solid-js';

export function useGameSessionCan(
  spaceId: Accessor<string>,
  game: Accessor<Pick<GameSession, 'creator'> | null>,
  permission: AppPermission
): Accessor<boolean> {
  const presence = useSpacePresence(spaceId);
  return useCan(permission, () => {
    const current = presence();
    return {
      spacePresence: current.status === 'loading' ? null : current.role,
      gameSessionCreatorId: game()?.creator ?? '',
    };
  });
}
