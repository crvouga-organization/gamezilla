export const CLIENT_OPENING_GROUPS = [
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
    match: (id: string) => id.includes('/platform/') && id.includes('-shared/'),
  },
  {
    name: 'opening-ui-root',
    match: (id: string) =>
      id.includes('/platform/ui-client/') &&
      !id.includes('illustration-item=') &&
      !id.includes('/assets/fluent-emoji/'),
  },
  {
    name: 'opening-app',
    match: (id: string) => id.includes('/platform/'),
  },
] as const;

export const CLIENT_BOOT_ENTRIES = [
  '/runtime-shared/src/app-subs-boot.ts',
  '/app-env-client/src/create-local-sync-engine.ts',
] as const;

export const GAME_PLUGIN_STAGE = 'game-plugins';
const GAME_PLUGIN_ENTRIES = [
  '/runtime-client/src/game-plugins-bundle.ts',
] as const;
export const NAVIGATION_STAGE = 'navigation';

const NAVIGATION_ENTRIES = [
  '/runtime-client/src/search-with-games.tsx',
  '/spaces-client/src/space.tsx',
  '/runtime-shared/src/app-subs-mutations.ts',
] as const;

const RETURNING_BOOT_ENTRIES = [
  '/product-ts/src/boot.ts',
  '/product-ts/src/full-browser-runtime.tsx',
  ...CLIENT_BOOT_ENTRIES,
  '/profile-client/src/ensure-profile.ts',
  '/moderation-shared/src/moderation-rules.ts',
  '/sync-engine-shared/src/write-capture.ts',
  '/sync-engine-client/src/apply-queued-mutation.ts',
] as const;

export const CLIENT_STAGES = {
  returning: RETURNING_BOOT_ENTRIES,
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/spaces-shared/src/load-game-plugins.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/ui-client/src/icons.ts',
  '/permissions-client/src/use-permissions.ts',
  '/game-ui-client/src/game-tile/index.tsx',
  '/spaces-client/src/space-refused-change-notice.tsx',
  '/spaces-client/src/reconcile-stopped-open-sessions.tsx',
  '/profile-client/src/ensure-profile.ts',
  '/chess-game-shared/src/chess-game.ts',
  '/game-catalog-shared/src/turn-games.ts',
  ...NAVIGATION_ENTRIES,
  '/notifications-client/src/notifications.tsx',
  '/profile-client/src/profile-screen.tsx',
  '/profile-client/src/profile-edit.tsx',
] as const;
