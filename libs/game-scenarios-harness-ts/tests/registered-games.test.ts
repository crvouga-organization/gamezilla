import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { committedCatalog } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { unexploredGames } from '@libs/scenario-catalog-harness-ts/participation';
import { scenarioGroup } from '@libs/scenario-catalog-harness-ts/scenario-groups';

const GROUPS_OF_GAMES = ['games', 'turn-games', 'arcade', 'puzzles'];

test('every registered game is explored by a target', () => {
  const catalogs = GROUPS_OF_GAMES.flatMap(
    (name) => committedCatalog(scenarioGroup(name)) ?? []
  );
  expect(
    unexploredGames(
      HARNESS_GAMES.map(({ shared }) => shared.id),
      catalogs
    )
  ).toEqual([]);
});
