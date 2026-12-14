export const CLIENT_BOOT_ENTRIES = [
  '/runtime-shared-ts/src/app-subs-boot.ts',
  '/app-env-client-ts/src/create-local-sync-engine.ts',
] as const;

export const GAME_PLUGIN_STAGE = 'game-plugins';
export const GAME_PLUGIN_ENTRIES = [
  '/runtime-client-ts/src/game-plugins-bundle.ts',
] as const;

export const DEFERRED_PLAY_ENTRIES = [
  '/spaces-client-ts/src/reconcile-stopped-open-sessions.tsx',
  '/profile-client-ts/src/ensure-profile.ts',
  '/game-catalog-shared-ts/src/turn-games.ts',
  '/spaces-client-ts/src/space.tsx',
  ...GAME_PLUGIN_ENTRIES,
  '/runtime-shared-ts/src/app-subs-mutations.ts',
] as const;
