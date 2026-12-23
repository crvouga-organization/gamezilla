export const LINGUI_CATALOG_SOURCES = [
  'product/account-privacy-client/src',
  'product/app-config-client/src',
  'product/app-env-client/src',
  'product/app-client/src',
  'product/auth-client/src',
  'product/battleship-client/src',
  'product/billing-client/src',
  'product/chess-puzzle-client/src',
  'product/chess-client/src',
  'product/chess-study-client/src',
  'product/connect-four-client/src',
  'product/friends-client/src',
  'product/game-matchmaking-client/src',
  'product/game-menu-client/src',
  'product/game-puzzle-client/src',
  'product/game-session-client/src',
  'product/hearts-client/src',
  'product/how-to-play-client/src',
  'product/light-cycles-client/src',
  'product/notifications-client/src',
  'product/numberlink-client/src',
  'product/observatory-client/src',
  'product/permissions-client/src',
  'product/pong-client/src',
  'product/profile-client/src',
  'product/puzzle-builder-client/src',
  'product/puzzle-draft-client/src',
  'product/puzzle-pack-builder-client/src',
  'product/puzzle-publication-client/src',
  'product/puzzle-workspace-client/src',
  'product/quick-play-client/src',
  'product/quoridor-client/src',
  'product/runtime-client/src',
  'product/search-client/src',
  'product/sokoban-client/src',
  'product/spaces-client/src',
  'product/synthetic-population-client/src',
  'product/word-tiles-client/src',
  'platform/battleship-board-client/src',
  'platform/chess-board-client/src',
  'platform/collab-ui-client/src',
  'platform/design-system-client/src',
  'platform/game-board-ui-client/src',
  'platform/game-companion-client/src',
  'platform/game-ui-client/src',
  'platform/quoridor-board-client/src',
  'platform/sokoban-board-client/src',
  'platform/space-ui-client/src',
  'platform/ui-catalog-client/src',
  'platform/ui-devtools-client/src',
  'platform/ui-records-client/src',
  'platform/ui-client/src',
  'platform/ui-semantic-client/src',
] as const;

export const LINGUI_MACRO_IMPORT =
  /^import\s+(?!type\b)[^;]*?from\s+['"](?:@lingui\/core|@platform\/lingui-solid-client)\/macro['"]/m;

const TEST_FILE = /(^|\/)(?:tests|stories)\/|\.test\.tsx?$/;

export function underCatalogSource(
  relFile: string,
  sources: readonly string[] = LINGUI_CATALOG_SOURCES
): boolean {
  return sources.some((dir) => relFile.startsWith(`${dir}/`));
}

export function macrosOutsideCatalog(
  files: readonly { readonly path: string; readonly text: string }[],
  sources: readonly string[] = LINGUI_CATALOG_SOURCES
): readonly string[] {
  return files
    .filter(
      (file) =>
        /\.tsx?$/.test(file.path) &&
        !TEST_FILE.test(file.path) &&
        LINGUI_MACRO_IMPORT.test(file.text) &&
        !underCatalogSource(file.path, sources)
    )
    .map((file) => file.path);
}

export function macrosNeverCompiled(
  files: readonly { readonly path: string; readonly text: string }[]
): readonly string[] {
  return files
    .filter(
      (file) =>
        file.path.endsWith('.ts') &&
        underCatalogSource(file.path) &&
        LINGUI_MACRO_IMPORT.test(file.text)
    )
    .map((file) => file.path);
}
