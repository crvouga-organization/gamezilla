export const LINGUI_CATALOG_SOURCES = [
  'platform/ui/design-system-client/src',
  'platform/ui/ui-catalog-client/src',
  'platform/ui/ui-client/src',
  'platform/ui/ui-command-client/src',
  'platform/ui/ui-devtools-client/src',
  'platform/ui/ui-inspection-client/src',
  'platform/ui/ui-semantic-client/src',
  'product/app-shell/app-config-client/src',
  'product/app-shell/app-env-client/src',
  'product/app-shell/app-root-client/src',
  'product/app-shell/app-shell-client/src',
  'product/app-shell/ui-records-client/src',
  'product/auth/auth-client/src',
  'product/auth/auth-devices-client/src',
  'product/auth/auth-passkey-client/src',
  'product/billing/billing-client/src',
  'product/friends/friends-client/src',
  'product/games/battleship/battleship-board-client/src',
  'product/games/battleship/battleship-client/src',
  'product/games/chess/chess-board-client/src',
  'product/games/chess/chess-puzzle-client/src',
  'product/games/chess/chess-root-client/src',
  'product/games/chess/chess-study-client/src',
  'product/games/connect-four/connect-four-client/src',
  'product/games/hearts/hearts-client/src',
  'product/games/light-cycles/light-cycles-client/src',
  'product/games/numberlink/numberlink-client/src',
  'product/games/pong/pong-client/src',
  'product/games/quoridor/quoridor-board-client/src',
  'product/games/quoridor/quoridor-client/src',
  'product/games/sokoban/sokoban-board-client/src',
  'product/games/sokoban/sokoban-client/src',
  'product/games/word-tiles/word-tiles-client/src',
  'product/notifications/notifications-client/src',
  'product/observatory/observatory-client/src',
  'product/permissions/permissions-client/src',
  'product/play/game-board-ui-client/src',
  'product/play/game-companion-client/src',
  'product/play/game-matchmaking-client/src',
  'product/play/game-menu-client/src',
  'product/play/game-puzzle-client/src',
  'product/play/game-session-client/src',
  'product/play/game-ui-client/src',
  'product/play/how-to-play-client/src',
  'product/play/quick-play-client/src',
  'product/profile/account-privacy-client/src',
  'product/profile/profile-client/src',
  'product/puzzles/puzzle-builder-client/src',
  'product/puzzles/puzzle-draft-client/src',
  'product/puzzles/puzzle-pack-builder-client/src',
  'product/puzzles/puzzle-publication-client/src',
  'product/puzzles/puzzle-workspace-client/src',
  'product/search/search-client/src',
  'product/spaces/collab-ui-client/src',
  'product/spaces/space-ui-client/src',
  'product/spaces/space-setup-client/src',
  'product/spaces/spaces-client/src',
] as const;

export const LINGUI_SOLID_MACRO = '@platform/lingui-solid-client/macro';
const LINGUI_MACRO_MODULES = new Set([
  '@lingui/core/macro',
  LINGUI_SOLID_MACRO,
]);
const MACRO_IMPORT =
  /^import\s+(?!type\b)[^;]*?from\s+['"]([^'"]+\/macro)['"]/gm;

export function hasLinguiMacroImport(source: string): boolean {
  return [...source.matchAll(MACRO_IMPORT)].some(
    ([, module]) => module !== undefined && LINGUI_MACRO_MODULES.has(module)
  );
}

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
        hasLinguiMacroImport(file.text) &&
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
        hasLinguiMacroImport(file.text)
    )
    .map((file) => file.path);
}
