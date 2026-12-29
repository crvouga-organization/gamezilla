import {
  GAME_PLUGIN_STAGE,
  GAME_RULES_STAGE,
  NAVIGATION_STAGE,
} from './start-stages.ts';

export const clientOpeningGroups = (
  isPlatform: (id: string) => boolean,
  isPlatformShared: (id: string) => boolean
) =>
  [
    {
      name: 'opening-solid',
      match: (id: string) =>
        id.includes('/node_modules/solid-js/') ||
        id.includes('/node_modules/@solidjs/'),
    },
    {
      name: 'opening-ui-sdk-foundation',
      match: (id: string) => id.includes('/@ui-sdk/core/dist/foundation/'),
    },
    {
      name: 'opening-ui-sdk',
      match: (id: string) => id.includes('/node_modules/'),
    },
    {
      name: 'opening-pkgs-shared',
      match: isPlatformShared,
    },
    {
      name: 'opening-ui-root',
      match: (id: string) =>
        id.includes('/platform/ui/ui-client/') &&
        !id.includes('illustration-item=') &&
        !id.includes('/assets/fluent-emoji/'),
    },
    {
      name: 'opening-recovery',
      match: (id: string) =>
        id.includes('/platform/ui/ui-recovery-client/') ||
        id.includes('/platform/kv/kv-web-client/') ||
        id.includes('/product/brand/product-identity-shared/') ||
        id.endsWith(
          '/product/app-shell/app-root-client/src/local-db-boot-marker.ts'
        ),
    },
    {
      name: 'opening-app',
      match: isPlatform,
    },
  ] as const;

export const CLIENT_BOOT_ENTRIES = [
  '/product/app-shell/app-shell-shared/src/app-subs-boot.ts',
  '/product/app-shell/app-env-client/src/create-local-sync-engine.ts',
] as const;

export const FULL_APP_PARTS = [
  { name: 'app-schemas', entries: ['/zod/v4/classic/schemas.js'] },
  {
    name: 'app-content',
    entries: [
      '/platform/ui/ui-semantic-client/src/semantic-collection.tsx',
      '/platform/ui/ui-semantic-client/src/semantic-session.tsx',
      '/platform/ui/ui-semantic-client/src/semantic-status.tsx',
    ],
  },
  {
    name: 'app-access',
    entries: [
      '/product/permissions/permissions-shared/src/permission-policy.ts',
      '/product/permissions/permissions-shared/src/read-access.ts',
      '/product/auth/auth-client/src/auth-bridge-refresh.ts',
    ],
  },
] as const;

export const GAME_RULE_ENTRIES = [
  '/product/games/chess/chess-game-shared/src/chess-game.ts',
  '/product/games/connect-four/connect-four-shared/src/connect-four-game.ts',
  '/product/games/battleship/battleship-shared/src/battleship-game.ts',
  '/product/games/numberlink/numberlink-shared/src/numberlink-game.ts',
  '/product/games/sokoban/sokoban-shared/src/sokoban-game.ts',
  '/product/games/quoridor/quoridor-shared/src/quoridor-game.ts',
  '/product/games/word-tiles/word-tiles-shared/src/word-tiles-game.ts',
  '/product/games/hearts/hearts-shared/src/hearts-game.ts',
  '/product/games/pong/pong-shared/src/pong-game.ts',
  '/product/games/light-cycles/light-cycles-shared/src/light-cycles-game.ts',
] as const;

const GAME_PLUGIN_ENTRIES = [
  '/product/app-shell/app-shell-client/src/game-plugins-bundle.ts',
  ...GAME_RULE_ENTRIES,
  '/product/games/chess/chess-root-client/src/chess-game-client.tsx',
  '/product/games/connect-four/connect-four-client/src/connect-four-game-client.tsx',
  '/product/games/battleship/battleship-client/src/battleship-game-client.tsx',
  '/product/games/numberlink/numberlink-client/src/numberlink-game-client.tsx',
  '/product/games/sokoban/sokoban-client/src/sokoban-game-client.tsx',
  '/product/games/quoridor/quoridor-client/src/quoridor-game-client.tsx',
  '/product/games/word-tiles/word-tiles-client/src/word-tiles-game-client.tsx',
  '/product/games/hearts/hearts-client/src/hearts-game-client.tsx',
  '/product/games/pong/pong-client/src/pong-game-client.tsx',
  '/product/games/light-cycles/light-cycles-client/src/light-cycles-game-client.tsx',
] as const;
const NAVIGATION_ENTRIES = [
  '/product/app-shell/app-shell-client/src/search-with-games.tsx',
  '/product/spaces/spaces-client/src/space.tsx',
  '/product/app-shell/app-shell-shared/src/app-subs-mutations.ts',
] as const;

export const START_ENTRIES = [
  ...CLIENT_BOOT_ENTRIES,
  '/product/moderation/moderation-shared/src/moderation-rules.ts',
  '/platform/sync-engine/sync-engine-shared/src/write-capture.ts',
  '/platform/sync-engine/sync-engine-client/src/apply-queued-mutation.ts',
] as const;

const RETURNING_BOOT_ENTRIES = [
  '/apps/stack/src/boot.ts',
  '/apps/stack/src/full-browser-runtime.tsx',
  ...CLIENT_BOOT_ENTRIES,
  '/product/profile/profile-client/src/ensure-profile.ts',
  '/product/moderation/moderation-shared/src/moderation-rules.ts',
  '/platform/sync-engine/sync-engine-shared/src/write-capture.ts',
  '/platform/sync-engine/sync-engine-client/src/apply-queued-mutation.ts',
] as const;

export const CLIENT_STAGES = {
  returning: RETURNING_BOOT_ENTRIES,
  [GAME_RULES_STAGE]: GAME_RULE_ENTRIES,
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/product/spaces/spaces-shared/src/load-game-plugins.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

const SPACE_STATE = {
  name: 'space-state',
  entries: [
    '/product/app-shell/app-module-shared/src/room-schema.ts',
    '/product/spaces/spaces-shared/src/games.ts',
    '/product/spaces/spaces-shared/src/space-device-control.ts',
    '/product/spaces/spaces-shared/src/join-space-mutation.ts',
    '/product/spaces/spaces-shared/src/mark-join-announced-mutation.ts',
  ],
} as const;
const PLAY_STATE = {
  name: 'play-state',
  entries: [
    '/platform/turn-game/turn-game-shared/src/daily-puzzles.ts',
    '/product/play/game-matchmaking-shared/src/match-room.ts',
    '/product/play/game-puzzle-shared/src/puzzle-sessions.ts',
    '/product/play/game-session-shared/src/game-session-outcome.ts',
    '/product/play/game-session-shared/src/game-session-state.ts',
  ],
} as const;
const GAME_SESSION = {
  name: 'game-session',
  entries: ['/product/play/game-session-shared/src/game-definition.ts'],
} as const;
const GAME_TOOLS = {
  name: 'game-tools',
  entries: [
    '/platform/turn-game/turn-game-shared/src/game-companion.ts',
    '/platform/turn-game/turn-game-shared/src/game-simulation.ts',
    '/product/play/game-analysis-shared/src/companion-search.ts',
    '/product/play/game-analysis-shared/src/scheduled-bots.ts',
  ],
} as const;

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/platform/ui/ui-client/src/icons.ts',
  '/product/permissions/permissions-client/src/use-permissions.ts',
  '/product/play/game-ui-client/src/game-tile/index.tsx',
  '/product/spaces/spaces-client/src/space-refused-change-notice.tsx',
  '/product/spaces/spaces-client/src/reconcile-stopped-open-sessions.tsx',
  '/product/profile/profile-client/src/ensure-profile.ts',
  SPACE_STATE,
  PLAY_STATE,
  GAME_SESSION,
  GAME_TOOLS,
  '/product/spaces/spaces-shared/src/load-game-plugins.ts',
  ...GAME_RULE_ENTRIES,
  '/product/profile/profile-shared/src/update-privacy-settings-mutation.ts',
  '/product/profile/profile-shared/src/update-profile-details-mutation.ts',
  ...NAVIGATION_ENTRIES,
  '/product/notifications/notifications-client/src/notifications.tsx',
  '/product/profile/profile-client/src/use-social-profile.ts',
  '/platform/ui/ui-semantic-client/src/semantic-selection.tsx',
  '/product/profile/profile-client/src/profile-screen.tsx',
  '/product/profile/profile-client/src/profile-edit.tsx',
] as const;
