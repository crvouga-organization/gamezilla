import { resolve } from 'node:path';
import {
  changedFiles as compareFiles,
  compare as compareRuns,
} from '@pkgs/experience-harness-ts/compare';
import type { WalkthroughRepository } from '@pkgs/experience-harness-ts/repository';
import {
  version as captureVersion,
  changes as gitChanges,
  productPath as isProductPath,
} from '@pkgs/experience-harness-ts/version';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
  workspaceOwner,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';

const root = findWorkspaceRoot(import.meta.dir);
const workspaces = readWorkspaces(root);
const ownerOf = workspaceOwner(workspaces, root);

const JOURNEY_FEATURES_BY_WORKSPACE: readonly (readonly [
  readonly string[],
  readonly string[],
])[] = [
  [
    ['games', 'matchmaking'],
    [
      '@libs/battleship-client-ts',
      '@libs/battleship-harness-ts',
      '@libs/battleship-shared-ts',
      '@libs/chess-game-shared-ts',
      '@libs/chess-puzzle-client-ts',
      '@libs/chess-puzzle-harness-ts',
      '@libs/chess-puzzle-server-ts',
      '@libs/chess-puzzle-shared-ts',
      '@libs/chess-root-client-ts',
      '@libs/chess-root-harness-ts',
      '@libs/chess-rules-shared-ts',
      '@libs/chess-study-client-ts',
      '@libs/connect-four-client-ts',
      '@libs/connect-four-harness-ts',
      '@libs/connect-four-shared-ts',
      '@libs/hearts-client-ts',
      '@libs/hearts-harness-ts',
      '@libs/hearts-shared-ts',
      '@libs/light-cycles-client-ts',
      '@libs/light-cycles-harness-ts',
      '@libs/light-cycles-shared-ts',
      '@libs/pong-client-ts',
      '@libs/pong-harness-ts',
      '@libs/pong-shared-ts',
      '@libs/quoridor-client-ts',
      '@libs/quoridor-harness-ts',
      '@libs/quoridor-shared-ts',
      '@libs/word-tiles-client-ts',
      '@libs/word-tiles-harness-ts',
      '@libs/word-tiles-shared-ts',
      '@pkgs/battleship-board-client-ts',
      '@pkgs/chess-board-core-shared-ts',
      '@pkgs/chess-board-root-client-ts',
      '@pkgs/chess-board-root-harness-ts',
      '@pkgs/chess-board-root-shared-ts',
      '@pkgs/chess-companion-shared-ts',
      '@pkgs/chess-rules-shared-ts',
      '@pkgs/hearts-board-client-ts',
      '@pkgs/quoridor-board-client-ts',
    ],
  ],
  [
    ['account'],
    [
      '@libs/billing-client-ts',
      '@libs/billing-harness-ts',
      '@libs/billing-server-ts',
      '@libs/billing-shared-ts',
      '@pkgs/billing-paddle-harness-ts',
      '@pkgs/billing-paddle-shared-ts',
      '@pkgs/billing-providers-server-ts',
      '@pkgs/billing-root-harness-ts',
      '@pkgs/billing-root-shared-ts',
      '@pkgs/billing-store-server-ts',
      '@pkgs/billing-stripe-harness-ts',
      '@pkgs/billing-stripe-server-ts',
      '@pkgs/billing-stripe-shared-ts',
    ],
  ],
  [
    ['social', 'spaces'],
    [
      '@libs/friends-client-ts',
      '@libs/friends-harness-ts',
      '@libs/friends-server-ts',
      '@libs/friends-shared-ts',
    ],
  ],
  [
    ['games', 'matchmaking', 'spaces'],
    [
      '@libs/game-catalog-shared-ts',
      '@libs/game-matchmaking-client-ts',
      '@libs/game-matchmaking-harness-ts',
      '@libs/game-matchmaking-search-shared-ts',
      '@libs/game-matchmaking-shared-ts',
      '@libs/game-matchmaking-upkeep-shared-ts',
      '@libs/game-menu-client-ts',
      '@libs/game-puzzle-catalogue-shared-ts',
      '@libs/game-puzzle-client-ts',
      '@libs/game-puzzle-daily-shared-ts',
      '@libs/game-puzzle-harness-ts',
      '@libs/game-puzzle-server-ts',
      '@libs/game-puzzle-shared-ts',
      '@libs/game-scenarios-harness-ts',
      '@libs/game-session-client-ts',
      '@libs/game-session-formal-harness-ts',
      '@libs/game-session-harness-ts',
      '@libs/game-session-server-ts',
      '@libs/game-session-shared-ts',
      '@libs/game-session-sub-shared-ts',
      '@libs/game-simulation-protocol-shared-ts',
      '@libs/game-simulation-shared-ts',
      '@pkgs/game-board-ui-client-ts',
      '@pkgs/game-companion-client-ts',
      '@pkgs/game-companion-shared-ts',
      '@pkgs/game-sensory-client-ts',
      '@pkgs/game-ui-client-ts',
    ],
  ],
  [
    ['social', 'matchmaking'],
    [
      '@libs/notifications-client-ts',
      '@libs/notifications-harness-ts',
      '@libs/notifications-server-ts',
      '@libs/notifications-shared-ts',
    ],
  ],
  [
    ['games'],
    [
      '@libs/numberlink-client-ts',
      '@libs/numberlink-harness-ts',
      '@libs/numberlink-shared-ts',
      '@libs/puzzle-builder-client-ts',
      '@libs/puzzle-draft-client-ts',
      '@libs/puzzle-models-harness-ts',
      '@libs/puzzle-pack-builder-client-ts',
      '@libs/puzzle-publication-client-ts',
      '@libs/puzzle-scenarios-harness-ts',
      '@libs/puzzle-workspace-client-ts',
      '@libs/sokoban-client-ts',
      '@libs/sokoban-harness-ts',
      '@libs/sokoban-mechanics-shared-ts',
      '@libs/sokoban-shared-ts',
      '@pkgs/sokoban-board-client-ts',
    ],
  ],
  [
    ['social', 'auth', 'account', 'profile'],
    [
      '@libs/profile-client-ts',
      '@libs/profile-harness-ts',
      '@libs/profile-shared-ts',
    ],
  ],
  [
    ['social', 'auth', 'navigation'],
    [
      '@libs/search-client-ts',
      '@libs/search-harness-ts',
      '@libs/search-shared-ts',
    ],
  ],
  [
    ['spaces', 'games', 'matchmaking'],
    [
      '@libs/spaces-client-ts',
      '@libs/spaces-device-shared-ts',
      '@libs/spaces-harness-ts',
      '@libs/spaces-server-ts',
      '@libs/spaces-shared-ts',
    ],
  ],
  [
    ['matchmaking'],
    [
      '@pkgs/matchmaking-formal-harness-ts',
      '@pkgs/matchmaking-root-harness-ts',
      '@pkgs/matchmaking-root-server-ts',
      '@pkgs/matchmaking-root-shared-ts',
      '@pkgs/matchmaking-sql-server-ts',
      '@pkgs/matchmaking-sql-shared-ts',
    ],
  ],
];
const featuresByWorkspace = new Map(
  JOURNEY_FEATURES_BY_WORKSPACE.flatMap(([features, packages]) =>
    packages.map((name) => [name, features] as const)
  )
);
const REVIEW_APP = '@apps/review-harness-ts';
const CAPTURE_APP = '@apps/harness-ts';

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
