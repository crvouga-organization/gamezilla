import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import type { GameClientAction } from '@product/spaces-shared/game';

export type SpaceActionGame = {
  readonly id: string;
  readonly title: string;
  readonly players?: number | undefined;
  readonly family?: string | undefined;
  readonly mode?: { readonly game: string } | undefined;
  readonly actions?: readonly GameClientAction[] | undefined;
};

export function encodeSpaceActionKey(gameId: string, screen: string): string {
  return `${gameId}:${screen}`;
}

export function decodeSpaceActionKey(
  raw: string
): { readonly gameId: string; readonly screen: string } | null {
  const split = raw.indexOf(':');
  if (split <= 0 || split >= raw.length - 1) return null;
  const gameId = raw.slice(0, split);
  const screen = raw.slice(split + 1);
  if (screen.includes(':')) return null;
  return { gameId, screen };
}

export function recentGameForMode(
  historyKeys: readonly string[],
  modeId: string,
  subScreens: readonly string[] = [],
  supports?: (gameId: string) => boolean
): string | null {
  const screens = new Set([modeId, ...subScreens]);
  let fallback: string | null = null;
  for (const raw of historyKeys) {
    const parsed = decodeSpaceActionKey(raw);
    if (parsed === null) continue;
    if (supports !== undefined && !supports(parsed.gameId)) continue;
    if (screens.has(parsed.screen)) return parsed.gameId;
    fallback ??= parsed.gameId;
  }
  return fallback;
}

export type GameToStart = {
  readonly id: string;
  readonly name: string;
  readonly kind: QuickPlayKind;
};

const PLAYED_ALONE = [
  ['vs-bot', 'computer'],
  ['puzzle-packs', 'puzzle'],
] as const;

function startWith(
  game: SpaceActionGame,
  actions: readonly GameClientAction[]
): GameToStart | undefined {
  const [, kind] =
    PLAYED_ALONE.find(([offered]) =>
      actions.some((action) => action.kind === offered)
    ) ?? [];
  return kind && { id: game.id, name: game.title, kind };
}

export function startAlone(game: SpaceActionGame): GameToStart | undefined {
  return startWith(game, game.actions ?? []);
}

function startAloneOffline(game: SpaceActionGame): GameToStart | undefined {
  const offline = (game.actions ?? []).filter(
    (action) => !action.requiresConnection
  );
  return startWith(game, offline);
}

export function gameToStart(
  games: readonly SpaceActionGame[],
  historyKeys: readonly string[]
): GameToStart | undefined {
  const byId = new Map(games.map((game) => [game.id, game]));
  const opened = historyKeys.flatMap((raw) => {
    const game = byId.get(decodeSpaceActionKey(raw)?.gameId ?? '');
    return game === undefined ? [] : [game];
  });
  for (const game of [...opened, ...games]) {
    const start = startAloneOffline(game);
    if (start !== undefined) return start;
  }
  return undefined;
}
