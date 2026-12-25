import { useGamesRegistry } from '@libs/spaces-client-ts/games-registry-context';

export function useGameTitle(): (gameId: string) => string {
  const games = useGamesRegistry();
  return (gameId) => games.find((game) => game.id === gameId)?.title ?? gameId;
}
