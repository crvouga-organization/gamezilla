import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SyncApp } from '@platform/sync-engine-harness/scenario-app';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { createPuzzleContentCatalog } from '@platform/turn-game-shared/puzzle-content-catalog';
import { AUTH_TABLES } from '@product/auth-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { createContentMutations } from '@product/game-puzzle-shared/content-mutations';
import { CONTENT_QUERIES } from '@product/game-puzzle-shared/content-query-registry';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { CONTENT_TOPIC_MAP } from '@product/game-puzzle-shared/content-topic-map';
import { uniqueTables } from '@product/permissions-shared/world';
import fc from 'fast-check';
import { contentClientsConverged } from './example-app-convergence';
import {
  contentSessionQuery,
  exampleContentBootstrapQuery,
} from './example-app-query';
import { examplePuzzleContent } from './example-app-rules';

function catalogFor(content: PuzzleContent) {
  return createPuzzleContentCatalog([
    { id: 'counting', puzzleContent: content },
    { id: 'other-counting', puzzleContent: content },
  ]);
}

export const exampleContentCatalog = catalogFor(examplePuzzleContent);
const tables = uniqueTables([
  ...CONTENT_TABLES,
  ...BILLING_TABLES,
  ...AUTH_TABLES,
]);

export function createContentApp(
  games: readonly {
    readonly id: string;
    readonly content: PuzzleContent;
    readonly sample: string;
  }[]
): SyncApp {
  const first = games[0];
  const sessionQuery = contentSessionQuery(games.map((game) => game.id));
  const catalog = createPuzzleContentCatalog(
    games.map((game) => ({ id: game.id, puzzleContent: game.content }))
  );
  return {
    pack: {
      localSchema: {
        domainSchema: registerTables(tables),
        cacheTableNames: tables.map((table) => table.name),
      },
      mutationRegistry: mutationRegistry(createContentMutations(catalog)),
      queryRegistry: queryRegistry([
        sessionQuery,
        exampleContentBootstrapQuery,
        ...CONTENT_QUERIES,
      ]),
      sessionQuery: { name: sessionQuery.name, params: {} },
      topicMap: CONTENT_TOPIC_MAP,
      checkAllInSync: contentClientsConverged(games.map((game) => game.id)),
    },
    domainOpArbs: ({ clientIds }) => [
      fc.record({
        clientId: fc.constantFrom(...clientIds),
        mutation: fc.constant('createPuzzleContent'),
        args: fc.nat({ max: 1_000 }).map((id) => ({
          documentId: `puzzle-${id}`,
          draftId: `draft-${id}`,
          gameId: first?.id ?? '',
          kind: 'puzzle',
          body: {
            title: 'River',
            description: '',
            difficulty: '',
            definition: first?.sample ?? '',
          },
        })),
      }),
    ],
  };
}

export function createContentExampleApp(content: PuzzleContent): SyncApp {
  return createContentApp([
    { id: 'counting', content, sample: 'target:2' },
    { id: 'other-counting', content, sample: 'target:2' },
  ]);
}

export const contentExampleApp = createContentExampleApp(examplePuzzleContent);
