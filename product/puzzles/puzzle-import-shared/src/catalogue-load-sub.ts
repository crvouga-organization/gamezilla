import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  defineSub,
  type SubManifest,
} from '@product/app-module-shared/manifest';
import { catalogueSources } from './catalogue-load';
import { CATALOGUE_LOAD_MUTATIONS } from './catalogue-load-mutations';
import { catalogueLoadQuery } from './catalogue-load-query';
import { catalogueLoadTable } from './catalogue-load-table';
import { CATALOGUE_LOAD_TOPIC_MAP } from './catalogue-load-topic-map';
import { catalogueSource } from './catalogue-source-contracts';

export const PUZZLE_CATALOGUE_SUB = defineSub({
  name: 'puzzle-catalogue',
  privacyExclusions: { chess_puzzle_load: 'catalogue' },
  tables: [catalogueLoadTable],
  topicMap: CATALOGUE_LOAD_TOPIC_MAP,
  queries: [catalogueLoadQuery, catalogueSource],
  mutations: async () => CATALOGUE_LOAD_MUTATIONS,
});

export function catalogueLoadSubs(
  games: TurnGames
): readonly SubManifest<'puzzle-catalogue'>[] {
  return catalogueSources(games).length === 0 ? [] : [PUZZLE_CATALOGUE_SUB];
}
