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
    match: (id: string) => id.includes('/pkgs/') && id.includes('-shared-ts/'),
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
      id.endsWith('/product/app-shell/app-root-client/src/local-db-boot-marker.ts'),
  },
  {
    name: 'opening-app',
    match: (id: string) => id.includes('/pkgs/'),
  },
] as const;

export const CLIENT_BOOT_ENTRIES = [
  '/runtime-shared-ts/src/app-subs-boot.ts',
  '/app-env-client-ts/src/create-local-sync-engine.ts',
] as const;

export const GAME_PLUGIN_STAGE = 'game-plugins';
const GAME_PLUGIN_ENTRIES = [
  '/runtime-client-ts/src/game-plugins-bundle.ts',
] as const;
export const NAVIGATION_STAGE = 'navigation';

const NAVIGATION_ENTRIES = [
  '/runtime-client-ts/src/search-with-games.tsx',
  '/spaces-client-ts/src/space.tsx',
  '/runtime-shared-ts/src/app-subs-mutations.ts',
] as const;

const RETURNING_BOOT_ENTRIES = [
  '/product-ts/src/boot.ts',
  '/product-ts/src/full-browser-runtime.tsx',
  ...CLIENT_BOOT_ENTRIES,
  '/profile-client-ts/src/ensure-profile.ts',
  '/moderation-shared-ts/src/moderation-rules.ts',
  '/sync-engine-shared-ts/src/write-capture.ts',
  '/sync-engine-client-ts/src/apply-queued-mutation.ts',
] as const;

export const CLIENT_STAGES = {
  returning: RETURNING_BOOT_ENTRIES,
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/spaces-shared-ts/src/load-game-plugins.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/ui-root-client-ts/src/icons.ts',
  '/permissions-client-ts/src/use-permissions.ts',
  '/game-ui-client-ts/src/game-tile/index.tsx',
  '/spaces-client-ts/src/space-refused-change-notice.tsx',
  '/spaces-client-ts/src/reconcile-stopped-open-sessions.tsx',
  '/profile-client-ts/src/ensure-profile.ts',
  '/chess-game-shared-ts/src/chess-game.ts',
  '/game-catalog-shared-ts/src/turn-games.ts',
  '/profile-shared-ts/src/update-privacy-settings-mutation.ts',
  '/profile-shared-ts/src/update-profile-details-mutation.ts',
  ...NAVIGATION_ENTRIES,
  '/notifications-client-ts/src/notifications.tsx',
  '/profile-client-ts/src/use-social-profile.ts',
  '/ui-semantic-client-ts/src/semantic-selection.tsx',
  '/profile-client-ts/src/profile-screen.tsx',
  '/profile-client-ts/src/profile-edit.tsx',
] as const;
