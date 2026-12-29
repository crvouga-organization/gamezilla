import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import { onSettled } from 'solid-js';

export function usePrepareGames(): void {
  const ensureGamesLoaded = useEnsureGamesLoaded();
  onSettled(() => {
    ensureGamesLoaded();
  });
}
