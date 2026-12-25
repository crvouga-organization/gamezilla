import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { committedCatalog } from '@product/scenario-catalog-harness/catalog-files';
import { unexploredGames } from '@product/scenario-catalog-harness/participation';
import { scenarioGroup } from '@product/scenario-catalog-harness/scenario-groups';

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
