import { useUnlock } from '@product/permissions-client/unlock';
import type { MatchedGamesLeft } from '@product/permissions-shared/matched-game-allowance';
import type { MatchedGamesLeftView } from './matchmaking-home-view';

export function useMatchedGamesLeft(
  left: () => MatchedGamesLeft | null
): () => MatchedGamesLeftView | undefined {
  const unlock = useUnlock();
  return () => {
    const shown = left();
    if (shown === null) return undefined;
    const label = unlock.label(shown.unlock);
    const onPress = () => unlock.run(shown.unlock);
    return {
      left: shown.left,
      action: label === undefined ? undefined : { label, onPress },
    };
  };
}
