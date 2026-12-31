import { useGameOutlines } from '@product/spaces-client/game-registry-source';
import { useGamesRegistry } from '@product/spaces-client/games-registry-context';

export function useGameTitle(): (gameId: string) => string {
  const games = useGamesRegistry();
  const outlines = useGameOutlines();
  return (gameId) => {
    const named = (game: { readonly id: string }) => game.id === gameId;
    return (games.find(named) ?? outlines.find(named))?.title ?? gameId;
  };
}
