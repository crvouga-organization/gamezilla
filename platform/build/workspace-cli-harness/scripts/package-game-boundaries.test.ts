import { describe, expect, test } from 'bun:test';
import { gameApiViolations } from './package-boundaries';
import {
  gameDomainViolations,
  gameIdentityViolations,
  gamePluginViolations,
  gameViolations,
} from './package-game-rules';

type NamedManifest = {
  readonly name: string;
  readonly game?: string;
  readonly gameRegistry?: boolean;
  readonly gameNames?: boolean;
};

const isolationWorkspace = new Map([
  [
    '@product/chess-match-shared',
    { name: '@product/chess-match-shared', game: 'chess' },
  ],
  ['@product/race-shared', { name: '@product/race-shared', game: 'race' }],
  ['@product/game-session-shared', { name: '@product/game-session-shared' }],
  [
    '@product/game-plugins-shared',
    { name: '@product/game-plugins-shared', gameRegistry: true },
  ],
]);

describe('game isolation', () => {
  test('a game may use the shared platform and its own packages', () => {
    expect(
      gameViolations(
        {
          name: '@product/race-client',
          game: 'race',
          dependencies: {
            '@product/race-shared': 'workspace:*',
            '@product/game-session-shared': 'workspace:*',
          },
        },
        isolationWorkspace
      )
    ).toEqual([]);
  });
  test('a game never depends on another game', () => {
    expect(
      gameViolations(
        {
          name: '@product/race-client',
          game: 'race',
          dependencies: { '@product/chess-match-shared': 'workspace:*' },
        },
        isolationWorkspace
      )
    ).toHaveLength(1);
  });
});

describe('game registries', () => {
  test('only a game registry composes concrete games', () => {
    const platform = {
      name: '@product/game-session-client',
      devDependencies: { '@product/race-shared': 'workspace:*' },
    };
    expect(gameViolations(platform, isolationWorkspace)).toHaveLength(1);
    expect(
      gameViolations({ ...platform, gameRegistry: true }, isolationWorkspace)
    ).toEqual([]);
  });
  test('depending on a registry composes every game, so only a registry may', () => {
    const catalog = {
      name: '@product/game-catalog-shared',
      dependencies: { '@product/game-plugins-shared': 'workspace:*' },
    };
    expect(gameViolations(catalog, isolationWorkspace)).toHaveLength(1);
    expect(
      gameViolations({ ...catalog, gameRegistry: true }, isolationWorkspace)
    ).toEqual([]);
  });
  test('a game never reaches its siblings through a registry', () => {
    expect(
      gameViolations(
        {
          name: '@product/race-harness',
          game: 'race',
          devDependencies: { '@product/game-plugins-shared': 'workspace:*' },
        },
        isolationWorkspace
      )
    ).toHaveLength(1);
    expect(
      gameViolations(
        { name: '@product/race-harness', game: 'race', gameRegistry: true },
        isolationWorkspace
      )
    ).toHaveLength(1);
  });
  test('a package named for a game declares it', () => {
    expect(
      gameViolations({ name: '@product/race-harness' }, isolationWorkspace)
    ).toEqual([
      '@product/race-harness is named for the game race; declare "game": "race"',
    ]);
  });
});

const apiWorkspace = new Map([
  [
    '@product/game-session-shared',
    {
      name: '@product/game-session-shared',
      gameApi: ['game-definition'],
    },
  ],
  [
    '@product/game-session-server',
    { name: '@product/game-session-server', gameApi: [] },
  ],
  ['@product/race-shared', { name: '@product/race-shared', game: 'race' }],
  ['@platform/sql-shared', { name: '@platform/sql-shared' }],
]);
const apiRace = { name: '@product/race-harness', game: 'race' };
const apiImports = (text: string, manifest: object = apiRace) =>
  gameApiViolations(manifest, {
    workspace: apiWorkspace,
    modules: new Set(),
    sources: [{ path: 'tests/race.test.ts', text }],
  });

describe('the game API', () => {
  test('a game imports the framework through its public modules', () => {
    // regression: composed-game-api-fixture-keeps-old-name
    expect(
      apiImports(
        [
          "import { defineGame } from '@product/game-session-shared/game-definition';",
          "import { raceRules } from '@product/race-shared/race-rules';",
          "import sql from '@platform/sql-shared/sql';",
        ].join('\n')
      )
    ).toEqual([]);
  });

  test('a game never imports a framework internal, in source, tests or types', () => {
    for (const text of [
      "import { newGameSession } from '@product/game-session-shared/game-session-state';",
      "import type { GameSession } from '@product/game-session-shared/game-session-state';",
      "export { newGameSession } from '@product/game-session-shared/game-session-state';",
      "const state = await import('@product/game-session-shared/game-session-state');",
    ])
      expect(apiImports(text)).toEqual([
        "tests/race.test.ts: imports @product/game-session-shared/game-session-state, which is @product/game-session-shared's own implementation, not its game API (game-definition). A game depends on what the framework promises: use a public module, add a focused read, action or fixture helper to one, or move a test of the framework's own behaviour into the framework",
      ]);
  });
});

describe('the game API: framework packages', () => {
  test('a framework package offering games nothing refuses every import', () => {
    expect(
      apiImports(
        "import { createGameSessionServer } from '@product/game-session-server/sub-server';"
      )
    ).toEqual([
      "tests/race.test.ts: imports @product/game-session-server/sub-server, which is @product/game-session-server's own implementation, not its game API (it offers games none). A game depends on what the framework promises: use a public module, add a focused read, action or fixture helper to one, or move a test of the framework's own behaviour into the framework",
    ]);
  });

  test('the framework itself may use its own internals', () => {
    expect(
      apiImports(
        "import { newGameSession } from '@product/game-session-shared/game-session-state';",
        { name: '@product/game-plugins-harness', gameRegistry: true }
      )
    ).toEqual([]);
  });

  test('a framework package lists only modules it has and is never a game', () => {
    expect(
      gameApiViolations(
        { name: '@product/game-menu-client', gameApi: ['game-client', 'gone'] },
        {
          workspace: apiWorkspace,
          modules: new Set(['game-client']),
          sources: [],
        }
      )
    ).toEqual([
      'gameApi lists "gone", which @product/game-menu-client does not have (src/gone.ts): list only modules a game may import',
    ]);
    expect(
      gameApiViolations(
        { name: '@product/race-shared', game: 'race', gameApi: [] },
        { workspace: apiWorkspace, modules: new Set(), sources: [] }
      )
    ).toEqual([
      '@product/race-shared is a game of race and declares a game API: only framework packages offer one',
    ]);
  });
});

describe('game identity', () => {
  const gameIds = new Set(['chess', 'race']);
  const scan = (
    text: string,
    manifest: NamedManifest = { name: '@product/game-session-shared' }
  ) =>
    gameIdentityViolations(manifest, {
      gameIds,
      sources: [{ path: 'src/a.ts', text }],
    });
  test('platform code never spells a game id', () => {
    expect(scan("if (game.id === 'race') return null;")).toEqual([
      "src/a.ts:1 spells the game 'race': platform code receives games through the registry's ports and never names one; a package that presents or covers named games declares \"gameNames\": true",
    ]);
    expect(scan('const name = `chess`;')).toHaveLength(1);
  });
  test('comments, longer names and the marked durable name are allowed', () => {
    expect(
      scan(
        [
          "// a game such as 'chess'",
          "const table = 'chess_multiplayer_games';",
          "export const NAMESPACE = 'chess'; // @durable-name",
        ].join('\n')
      )
    ).toEqual([]);
  });
  test('a package that declares game names may name games', () => {
    expect(
      scan("const id = 'chess';", {
        name: '@product/game-board-ui-client',
        gameNames: true,
      })
    ).toEqual([]);
  });
  test('a game and a registry may name games', () => {
    expect(
      scan("const id = 'chess';", {
        name: '@product/chess-match-shared',
        game: 'chess',
      })
    ).toEqual([]);
    expect(
      scan("const id = 'race';", {
        name: '@product/game-plugins-shared',
        gameRegistry: true,
      })
    ).toEqual([]);
  });
});

const domainRace = { name: '@product/race-shared', game: 'race' };
const scanDomain = (text: string, manifest: object = domainRace) =>
  gameDomainViolations(manifest, {
    sources: [{ path: 'src/race.ts', text }],
  });
describe('game domains', () => {
  test('a game supplies contracts and uses the framework', () => {
    expect(
      scanDomain(
        [
          "import { defineGame } from '@product/game-session-shared/game-definition';",
          "import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';",
          "import sql from '@platform/sql-shared/sql';",
        ].join('\n')
      )
    ).toEqual([]);
  });
  test('a game never creates a domain, statically, dynamically or by type', () => {
    for (const text of [
      "import { defineMutation } from '@platform/sync-engine-shared/define-mutation';",
      "import type { DefineMutation } from '@platform/sync-engine-shared/define-mutation';",
      "const m = await import('@platform/sync-engine-shared/define-mutation');",
    ])
      expect(scanDomain(text)).toEqual([
        'src/race.ts: imports @platform/sync-engine-shared/define-mutation, which creates a mutation: a game owns no domain. Games supply contracts (defineGame, defineGameClient, capabilities); the domain belongs in the framework packages (game-session, game-matchmaking, game-puzzle), parameterized by the game',
      ]);
  });
  test('queries, topic maps, tables, subs, consumers, routes and writes are a domain', () => {
    for (const module of [
      '@platform/sync-engine-shared/define-query',
      '@platform/sync-engine-shared/topic-map',
      '@platform/db-schema-shared/define-table',
      '@product/app-module-shared/manifest',
      '@product/app-module-shared/server',
      '@platform/outbox-shared/define-consumer',
      'hono',
      'hono/body-limit',
      '@platform/sync-engine-client/mutation-client-context',
    ])
      expect(scanDomain(`import x from '${module}';`)).toHaveLength(1);
  });
});

describe('game domain reads', () => {
  test('a game reads no domain of its own, while the engine hook stays open', () => {
    for (const module of [
      '@platform/sync-engine-client/create-query',
      '@platform/sync-engine-snapshots-client/sql-watch',
    ])
      expect(scanDomain(`import { createQuery } from '${module}';`)).toEqual([
        `src/race.ts: imports ${module}, which creates a client read path: a game owns no domain. Games supply contracts (defineGame, defineGameClient, capabilities); the domain belongs in the framework packages (game-session, game-matchmaking, game-puzzle), parameterized by the game`,
      ]);
    expect(
      scanDomain(
        "import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';"
      )
    ).toEqual([]);
  });
  test('the framework creates the domain', () => {
    expect(
      scanDomain(
        "import { defineMutation } from '@platform/sync-engine-shared/define-mutation';",
        { name: '@product/game-session-shared' }
      )
    ).toEqual([]);
  });
});

describe('game plugins', () => {
  const workspace = new Map([
    ['@product/race-shared', { name: '@product/race-shared', game: 'race' }],
    ['@product/game-session-shared', { name: '@product/game-session-shared' }],
  ]);
  const runtime = {
    name: '@product/app-shell-shared',
    category: 'isomorphic',
    gameRegistry: true,
    dependencies: { '@product/race-shared': 'workspace:*' },
  };
  test('a composition root never imports one game', () => {
    expect(gamePluginViolations(runtime, workspace)).toEqual([
      '@product/app-shell-shared depends on @product/race-shared of game race: only a plugin list ("gamePlugins": true) names games; composition roots reach games through GAME_DEFINITIONS / GAME_CLIENT_DEFINITIONS, never by importing one game',
    ]);
  });
  test('a plugin list, a game, a harness, an app and dev dependencies may name games', () => {
    for (const manifest of [
      { ...runtime, name: '@product/game-plugins-shared', gamePlugins: true },
      { ...runtime, name: '@product/race-client', game: 'race' },
      { ...runtime, name: '@product/race-harness', category: 'harness' },
      { ...runtime, name: '@apps/client' },
      {
        ...runtime,
        dependencies: { '@product/game-session-shared': 'workspace:*' },
        devDependencies: { '@product/race-shared': 'workspace:*' },
      },
    ])
      expect(
        gamePluginViolations(
          manifest,
          workspace,
          manifest.name.startsWith('@apps/') ? 'apps' : 'product'
        )
      ).toEqual([]);
  });
  test('a plugin list is a game registry', () => {
    expect(
      gamePluginViolations(
        { name: '@product/game-plugins-client', gamePlugins: true },
        workspace
      )
    ).toEqual([
      '@product/game-plugins-client is a game plugin list: declare "gameRegistry": true, since it composes games',
    ]);
  });
});
