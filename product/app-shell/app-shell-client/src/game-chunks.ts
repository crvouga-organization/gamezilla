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

export const GAME_PLUGIN_STAGE = 'game-plugins';
const GAME_PLUGIN_ENTRIES = [
  '/product/app-shell/app-shell-client/src/game-plugins-bundle.ts',
] as const;
export const NAVIGATION_STAGE = 'navigation';

const NAVIGATION_ENTRIES = [
  '/product/app-shell/app-shell-client/src/search-with-games.tsx',
  '/product/spaces/spaces-client/src/space.tsx',
  '/product/app-shell/app-shell-shared/src/app-subs-mutations.ts',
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
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/product/spaces/spaces-shared/src/load-game-plugins.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/platform/ui/ui-client/src/icons.ts',
  '/product/permissions/permissions-client/src/use-permissions.ts',
  '/product/play/game-ui-client/src/game-tile/index.tsx',
  '/product/spaces/spaces-client/src/space-refused-change-notice.tsx',
  '/product/spaces/spaces-client/src/reconcile-stopped-open-sessions.tsx',
  '/product/profile/profile-client/src/ensure-profile.ts',
  '/product/games/chess/chess-game-shared/src/chess-game.ts',
  '/product/game-catalog/game-catalog-shared/src/turn-games.ts',
  '/product/profile/profile-shared/src/update-privacy-settings-mutation.ts',
  '/product/profile/profile-shared/src/update-profile-details-mutation.ts',
  ...NAVIGATION_ENTRIES,
  '/product/notifications/notifications-client/src/notifications.tsx',
  '/product/profile/profile-client/src/use-social-profile.ts',
  '/platform/ui/ui-semantic-client/src/semantic-selection.tsx',
  '/product/profile/profile-client/src/profile-screen.tsx',
  '/product/profile/profile-client/src/profile-edit.tsx',
] as const;
