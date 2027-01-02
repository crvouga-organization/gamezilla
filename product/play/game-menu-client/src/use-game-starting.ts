import { useStillArriving } from '@platform/ui-semantic-client/semantic-arrival';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { quickPlayKind } from '@product/quick-play-client/quick-play-kind';
import {
  SPACE_GAME_PARAM,
  SPACE_PLAY_PARAM,
} from '@product/spaces-client/space-routes';

/**
 * A link that starts a game passes through this menu on its way. The person
 * asked for the game, so they see it and not the choices being made for them.
 */
export function useGameStarting(
  gameId: () => string,
  chosen: () => boolean
): void {
  const params = useLocalSearchParams<{
    game?: string | undefined;
    play?: string | undefined;
  }>();
  useStillArriving(() => {
    const kind = quickPlayKind(params()[SPACE_PLAY_PARAM]);
    if (kind === null || params()[SPACE_GAME_PARAM] !== gameId()) return false;
    return kind !== 'person' || !chosen();
  }, true);
}
