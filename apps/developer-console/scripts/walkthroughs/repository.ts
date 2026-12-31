import { resolve } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import {
  changedFiles as compareFiles,
  compare as compareRuns,
} from '@product/experience-harness/compare';
import type { WalkthroughRepository } from '@product/experience-harness/repository';
import {
  version as captureVersion,
  changes as gitChanges,
  productPath as isProductPath,
} from '@product/experience-harness/version';

const root = findWorkspaceRoot(import.meta.dir);
const workspaces = readWorkspaces(root);
const ownerOf = workspaceOwner(workspaces, root);

const JOURNEY_FEATURES_BY_WORKSPACE: readonly (readonly [
  readonly string[],
  readonly string[],
])[] = [
  [['chess'], ['@product/chess-history-client']],
  [
    ['games', 'matchmaking'],
    [
      '@product/battleship-client',
      '@product/battleship-harness',
      '@product/battleship-shared',
      '@product/chess-game-shared',
      '@product/chess-puzzle-client',
      '@product/chess-puzzle-harness',
      '@product/chess-puzzle-server',
      '@product/chess-puzzle-shared',
      '@product/chess-root-client',
      '@product/chess-root-harness',
      '@product/chess-match-shared',
      '@product/chess-study-client',
      '@product/connect-four-client',
      '@product/connect-four-harness',
      '@product/connect-four-shared',
      '@product/hearts-client',
      '@product/hearts-harness',
      '@product/hearts-shared',
      '@product/light-cycles-client',
      '@product/light-cycles-harness',
      '@product/light-cycles-shared',
      '@product/pong-client',
      '@product/pong-harness',
      '@product/pong-shared',
      '@product/quoridor-client',
      '@product/quoridor-harness',
      '@product/quoridor-shared',
      '@product/word-tiles-client',
      '@product/word-tiles-harness',
      '@product/word-tiles-shared',
      '@product/battleship-board-client',
      '@product/chess-board-core-shared',
      '@product/chess-board-client',
      '@product/chess-board-harness',
      '@product/chess-board-shared',
      '@product/chess-companion-shared',
      '@product/chess-rules-shared',
      '@product/hearts-board-client',
      '@product/quoridor-board-client',
    ],
  ],
  [
    ['account'],
    [
      '@product/billing-client',
      '@product/billing-harness',
      '@product/billing-server',
      '@product/billing-shared',
      '@platform/payments-paddle-harness',
      '@platform/payments-paddle-shared',
      '@platform/payments-providers-server',
      '@platform/payments-harness',
      '@platform/payments-shared',
      '@platform/payments-app-stores-server',
      '@platform/payments-stripe-harness',
      '@platform/payments-stripe-server',
      '@platform/payments-stripe-shared',
    ],
  ],
  [
    ['social', 'spaces'],
    [
      '@product/friends-client',
      '@product/friends-harness',
      '@product/friends-server',
      '@product/friends-shared',
    ],
  ],
  [
    ['games', 'matchmaking', 'spaces'],
    [
      '@product/game-catalog-shared',
      '@product/game-matchmaking-client',
      '@product/game-matchmaking-harness',
      '@product/game-matchmaking-search-shared',
      '@product/game-matchmaking-shared',
      '@product/game-matchmaking-upkeep-shared',
      '@product/game-menu-client',
      '@product/puzzle-import-shared',
      '@product/game-puzzle-client',
      '@product/game-puzzle-daily-shared',
      '@product/game-puzzle-harness',
      '@product/puzzle-catalogue-server',
      '@product/game-puzzle-shared',
      '@product/game-scenarios-harness',
      '@product/game-session-client',
      '@product/game-session-formal-harness',
      '@product/game-session-harness',
      '@product/game-session-server',
      '@product/game-session-shared',
      '@product/game-session-app-module-shared',
      '@product/game-simulation-protocol-shared',
      '@product/game-simulation-shared',
      '@product/game-board-ui-client',
      '@product/game-companion-client',
      '@product/game-companion-shared',
      '@product/game-sensory-client',
      '@product/game-ui-client',
    ],
  ],
  [
    ['social', 'matchmaking'],
    [
      '@product/notifications-client',
      '@product/notifications-harness',
      '@product/notifications-server',
      '@product/notifications-shared',
    ],
  ],
  [
    ['games'],
    [
      '@product/numberlink-client',
      '@product/numberlink-harness',
      '@product/numberlink-shared',
      '@product/puzzle-builder-client',
      '@product/puzzle-draft-client',
      '@product/puzzle-models-harness',
      '@product/puzzle-pack-builder-client',
      '@product/puzzle-publication-client',
      '@product/puzzle-scenarios-harness',
      '@product/puzzle-workspace-client',
      '@product/sokoban-client',
      '@product/sokoban-harness',
      '@product/sokoban-mechanics-shared',
      '@product/sokoban-shared',
      '@product/sokoban-board-client',
    ],
  ],
  [
    ['social', 'auth', 'account', 'profile'],
    [
      '@product/profile-client',
      '@product/profile-harness',
      '@product/profile-shared',
    ],
  ],
  [
    ['social', 'auth', 'navigation'],
    [
      '@product/search-client',
      '@product/search-harness',
      '@product/search-shared',
    ],
  ],
  [
    ['spaces', 'games', 'matchmaking'],
    [
      '@product/spaces-client',
      '@product/spaces-device-shared',
      '@product/spaces-harness',
      '@product/spaces-server',
      '@product/spaces-shared',
    ],
  ],
  [
    ['matchmaking'],
    [
      '@platform/matchmaking-formal-harness',
      '@platform/matchmaking-harness',
      '@platform/matchmaking-server',
      '@platform/matchmaking-shared',
      '@platform/matchmaking-sql-server',
      '@platform/matchmaking-sql-shared',
    ],
  ],
];
const featuresByWorkspace = new Map(
  JOURNEY_FEATURES_BY_WORKSPACE.flatMap(([features, packages]) =>
    packages.map((name) => [name, features] as const)
  )
);
const REVIEW_APP = '@apps/review-console';
const CAPTURE_APP = '@apps/developer-console';

export const repository: WalkthroughRepository = {
  root,
  routeSources: () =>
    workspaceFiles(
      workspaces.filter(
        (workspace) =>
          workspaceTier(workspace) === 'product' &&
          workspaceCategory(workspace) === 'client'
      ),
      'src/{sub-client,spaces-client-factory,route-table}.ts{,x}'
    ),
  features: (path) => featuresByWorkspace.get(ownerOf(path)?.name ?? ''),
  isReviewFile: (path) => ownerOf(path)?.name === REVIEW_APP,
  isHarnessFile: (path) => {
    const owner = ownerOf(path);
    if (!owner) return false;
    if (owner.name === CAPTURE_APP) {
      const local = resolve(root, path).slice(owner.directory.length + 1);
      return /^(?:scripts|tests)\/walkthroughs\//.test(local);
    }
    return (
      workspaceTier(owner) !== 'apps' && workspaceCategory(owner) === 'harness'
    );
  },
};

export const changes = gitChanges.bind(undefined, root);
export const version = captureVersion.bind(undefined, repository);
export const productPath = isProductPath.bind(undefined, repository);
export const changedFiles = compareFiles.bind(undefined, repository);
export const compare = compareRuns.bind(undefined, repository);
