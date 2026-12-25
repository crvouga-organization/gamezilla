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
        id.includes('/pkgs/ui-root-client-ts/') &&
        !id.includes('illustration-item=') &&
        !id.includes('/assets/fluent-emoji/'),
    },
    {
      name: 'opening-recovery',
      match: (id: string) =>
        id.includes('/pkgs/ui-recovery-client-ts/') ||
        id.includes('/pkgs/kv-web-client-ts/') ||
        id.includes('/libs/product-identity-shared-ts/') ||
        id.endsWith('/libs/app-root-client-ts/src/local-db-boot-marker.ts'),
    },
    {
      name: 'opening-app',
      match: isPlatform,
    },
  ] as const;

export const CLIENT_BOOT_ENTRIES = [
  '/libs/runtime-shared-ts/src/app-subs-boot.ts',
  '/libs/app-env-client-ts/src/create-local-sync-engine.ts',
] as const;

export const GAME_PLUGIN_STAGE = 'game-plugins';
const GAME_PLUGIN_ENTRIES = [
  '/libs/runtime-client-ts/src/game-plugins-bundle.ts',
] as const;
export const NAVIGATION_STAGE = 'navigation';

const NAVIGATION_ENTRIES = [
  '/libs/runtime-client-ts/src/search-with-games.tsx',
  '/libs/spaces-client-ts/src/space.tsx',
  '/libs/runtime-shared-ts/src/app-subs-mutations.ts',
] as const;

const RETURNING_BOOT_ENTRIES = [
  '/apps/product-ts/src/boot.ts',
  '/apps/product-ts/src/full-browser-runtime.tsx',
  ...CLIENT_BOOT_ENTRIES,
  '/libs/profile-client-ts/src/ensure-profile.ts',
  '/libs/moderation-shared-ts/src/moderation-rules.ts',
  '/pkgs/sync-engine-shared-ts/src/write-capture.ts',
  '/pkgs/sync-engine-client-ts/src/apply-queued-mutation.ts',
] as const;

export const CLIENT_STAGES = {
  returning: RETURNING_BOOT_ENTRIES,
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/libs/spaces-shared-ts/src/load-game-plugins.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/pkgs/ui-root-client-ts/src/icons.ts',
  '/libs/permissions-client-ts/src/use-permissions.ts',
  '/pkgs/game-ui-client-ts/src/game-tile/index.tsx',
  '/libs/spaces-client-ts/src/space-refused-change-notice.tsx',
  '/libs/spaces-client-ts/src/reconcile-stopped-open-sessions.tsx',
  '/libs/profile-client-ts/src/ensure-profile.ts',
  '/libs/chess-game-shared-ts/src/chess-game.ts',
  '/libs/game-catalog-shared-ts/src/turn-games.ts',
  '/libs/profile-shared-ts/src/update-privacy-settings-mutation.ts',
  '/libs/profile-shared-ts/src/update-profile-details-mutation.ts',
  ...NAVIGATION_ENTRIES,
  '/libs/notifications-client-ts/src/notifications.tsx',
  '/libs/profile-client-ts/src/use-social-profile.ts',
  '/pkgs/ui-semantic-client-ts/src/semantic-selection.tsx',
  '/libs/profile-client-ts/src/profile-screen.tsx',
  '/libs/profile-client-ts/src/profile-edit.tsx',
] as const;
