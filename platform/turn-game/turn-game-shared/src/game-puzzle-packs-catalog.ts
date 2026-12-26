import {
  assertPuzzlePacksRegistration,
  type PuzzlePacks,
} from './game-puzzle-packs';

export type PuzzlePacksCatalog = {
  readonly byId: (id: string) => PuzzlePacks | undefined;
};

export function createPuzzlePacksCatalog(
  games: readonly {
    readonly id: string;
    readonly puzzlePacks?: PuzzlePacks;
  }[]
): PuzzlePacksCatalog {
  const content = new Map<string, PuzzlePacks>();
  for (const game of games) {
    if (game.puzzlePacks === undefined) continue;
    if (content.has(game.id))
      throw new Error(
        `Duplicate Puzzle Packs registration for game ${game.id}`
      );
    assertPuzzlePacksRegistration(game.id, game.puzzlePacks);
    content.set(game.id, game.puzzlePacks);
  }
  return { byId: (id) => content.get(id) };
}
