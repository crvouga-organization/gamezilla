import type { GameClientRegistration } from './game-client';

export class StoryGameCatalog {
  constructor(readonly games: readonly GameClientRegistration[]) {}
}

export function storyGame(
  loaded: Record<string, unknown>,
  choice: { id: string }
) {
  const catalog = loaded['catalogGames'];
  if (!(catalog instanceof StoryGameCatalog))
    throw new Error('The game menu story requires its catalog loader');
  const game = catalog.games.find((entry) => entry.id === choice.id);
  if (!game) throw new Error('Unknown catalog game: ' + choice.id);
  return game;
}

export function storyGameAt(loaded: Record<string, unknown>, index: number) {
  const catalog = loaded['catalogGames'];
  if (!(catalog instanceof StoryGameCatalog))
    throw new Error('The game menu story requires its catalog loader');
  const game = catalog.games[index];
  if (!game) throw new Error(`The catalog has no game ${String(index + 1)}`);
  return game;
}
