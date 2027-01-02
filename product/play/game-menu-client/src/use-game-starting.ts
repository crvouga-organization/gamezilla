import { useStillArriving } from '@platform/ui-semantic-client/semantic-arrival';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSpaceSessionUi } from '@product/spaces-client/space-session-ui-context';
import { useStartingLink } from '@product/spaces-client/starting-link';
import { useSpaceCan } from '@product/spaces-client/use-space-can';

/**
 * A link that starts a game passes through this menu on its way. The person
 * asked for the game, so they see it and not the choices being made for them.
 */
export function useGameStarting(
  gameId: () => string,
  chosen: () => boolean
): void {
  const session = useSpaceSessionUi();
  const link = useStartingLink(
    useSpaceCan(() => session.spaceId, PERMISSION.spacesShowScreen)
  );
  useStillArriving(() => {
    const starting = link();
    if (starting?.game !== gameId()) return false;
    return starting.kind !== 'person' || !chosen();
  }, true);
}
