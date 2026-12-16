function matchesUiRootSegment(
  id: string,
  segments: readonly string[]
): boolean {
  if (!id.includes('/pkgs/ui-root-client-ts/src/')) return false;
  return segments.some((segment) => id.includes(segment));
}

const UI_ROOT_CHROME_SEGMENTS = [
  '/app-',
  '/bottom-tab-bar',
  '/screen-',
  '/collection-screen',
  '/action-bar',
  '/overflow-menu',
  '/pull-to-refresh',
  '/card/',
  '/top-bar/',
  '/landmarks/',
  '/scroll',
] as const;

const UI_ROOT_FEEDBACK_SEGMENTS = [
  '/toast',
  '/notice',
  '/empty-state',
  '/error-state',
  '/loading-state',
  '/state-block',
  '/spinner',
  '/badge',
  '/status-dot',
  '/badged-icon',
  '/visually-hidden',
  '/overlay-portal',
  '/surface-stack',
] as const;

export const CLIENT_OPENING_GROUPS = [
  {
    name: 'opening-zod',
    match: (id: string) => id.includes('/node_modules/zod/'),
  },
  {
    name: 'opening-otel',
    match: (id: string) => id.includes('/node_modules/@opentelemetry/'),
  },
  {
    name: 'opening-ui-sdk-foundation',
    match: (id: string) => id.includes('/@ui-sdk/core/dist/foundation/'),
  },
  {
    name: 'opening-ui-sdk-core',
    match: (id: string) => id.includes('/@ui-sdk/core/'),
  },
  {
    name: 'opening-ui-sdk',
    match: (id: string) => id.includes('/node_modules/@ui-sdk/'),
  },
  {
    name: 'opening-solid',
    match: (id: string) =>
      id.includes('/node_modules/solid-js/') ||
      id.includes('/node_modules/@solidjs/'),
  },
  {
    name: 'opening-lingui',
    match: (id: string) => id.includes('/node_modules/@lingui/'),
  },
  {
    name: 'opening-vendor',
    match: (id: string) => id.includes('/node_modules/'),
  },
  {
    name: 'opening-pkgs-ui-shared',
    match: (id: string) => id.includes('/pkgs/ui-root-shared-ts/'),
  },
  {
    name: 'opening-pkgs-sync-shared',
    match: (id: string) =>
      id.includes('/pkgs/') &&
      id.includes('-shared-ts/') &&
      (id.includes('/sync-engine-') || id.includes('/sql-client-')),
  },
  {
    name: 'opening-pkgs-shared',
    match: (id: string) => id.includes('/pkgs/') && id.includes('-shared-ts/'),
  },
  {
    name: 'opening-pkgs-ui-root-chrome',
    match: (id: string) => matchesUiRootSegment(id, UI_ROOT_CHROME_SEGMENTS),
  },
  {
    name: 'opening-pkgs-ui-root-feedback',
    match: (id: string) => matchesUiRootSegment(id, UI_ROOT_FEEDBACK_SEGMENTS),
  },
  {
    name: 'opening-pkgs-ui-root',
    match: (id: string) =>
      id.includes('/pkgs/ui-root-client-ts/') &&
      !id.includes('illustration-item=') &&
      !id.includes('/assets/fluent-emoji/'),
  },
  {
    name: 'opening-pkgs-semantic',
    match: (id: string) => id.includes('/pkgs/ui-semantic-client-ts/'),
  },
  {
    name: 'opening-pkgs-design',
    match: (id: string) =>
      id.includes('/pkgs/design-system-client-ts/') ||
      id.includes('/pkgs/collab-ui-client-ts/') ||
      id.includes('/pkgs/ui-shell-client-ts/'),
  },
  {
    name: 'opening-pkgs-sync',
    match: (id: string) =>
      id.includes('/pkgs/sync-engine-') || id.includes('/pkgs/sql-client-'),
  },
  {
    name: 'opening-pkgs',
    match: (id: string) => id.includes('/pkgs/'),
  },
] as const;

export const CLIENT_BOOT_ENTRIES = [
  '/runtime-shared-ts/src/app-subs-boot.ts',
  '/app-env-client-ts/src/create-local-sync-engine.ts',
] as const;

export const GAME_PLUGIN_STAGE = 'game-plugins';
export const GAME_PLUGIN_ENTRIES = [
  '/runtime-client-ts/src/game-plugins-bundle.ts',
] as const;
export const NAVIGATION_STAGE = 'navigation';

const NAVIGATION_ENTRIES = [
  '/search-client-ts/src/search.tsx',
  '/spaces-client-ts/src/space.tsx',
  '/runtime-shared-ts/src/app-subs-mutations.ts',
] as const;

export const CLIENT_STAGES = {
  [GAME_PLUGIN_STAGE]: GAME_PLUGIN_ENTRIES,
  [NAVIGATION_STAGE]: [
    '/spaces-shared-ts/src/load-game-plugins.ts',
    '/app-root-shared-ts/src/en-messages.ts',
    ...NAVIGATION_ENTRIES,
  ],
};

export const DEFERRED_SCREEN_ENTRIES = [
  '/@ui-sdk/core/dist/foundation/platform/announce.js',
  '/ui-root-client-ts/src/icons-search.ts',
  '/ui-root-client-ts/src/icons-other.ts',
  '/game-ui-client-ts/src/game-tile/index.tsx',
  '/spaces-client-ts/src/space-refused-change-notice.tsx',
  '/spaces-client-ts/src/reconcile-stopped-open-sessions.tsx',
  '/profile-client-ts/src/ensure-profile.ts',
  '/game-catalog-shared-ts/src/turn-games.ts',
  ...NAVIGATION_ENTRIES,
  '/notifications-client-ts/src/notifications.tsx',
  '/profile-client-ts/src/profile-screen.tsx',
  '/profile-client-ts/src/profile-edit.tsx',
] as const;
