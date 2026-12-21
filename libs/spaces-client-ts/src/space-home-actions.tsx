import type {
  GameClientAction,
  GameQuickActionKind,
} from '@libs/spaces-shared-ts/game';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameShortcut } from '@pkgs/space-ui-client-ts/visit';

export type SpaceActionGame = {
  readonly id: string;
  readonly title: string;
  readonly players?: number | undefined;
  readonly family?: string | undefined;
  readonly mode?: { readonly game: string } | undefined;
  readonly actions?: readonly GameClientAction[] | undefined;
};

export type SpaceActionCopy = (
  gameName: string,
  kind: GameQuickActionKind
) => { readonly title: string; readonly caption: string };

const MAX_QUICK_ACTIONS = 4;
const MAX_TOGETHER_PICKS = 2;
const MAX_RECENT_PICKS = 2;

export const SPACE_QUICK_ACTIONS_TEST_ID = 'space-quick-actions';
export const SPACE_HOME_INVITE_TEST_ID = 'space-home-invite';

export function spaceQuickActionTestId(gameId: string, screen: string): string {
  return `space-quick-action-${gameId}-${screen}`;
}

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

export function useSpaceActionCopy(): SpaceActionCopy {
  const { t } = useLingui();
  return (title, kind) => {
    switch (kind) {
      case 'puzzles':
        return { title, caption: t`Rated puzzles` };
      case 'puzzle-packs':
        return { title, caption: t`Puzzles` };
      case 'matchmaking':
        return { title, caption: t`Rated match` };
      case 'vs-bot':
        return { title, caption: t`Vs bots` };
      case 'vs-human':
        return { title, caption: t`With friends` };
      case 'puzzle-build':
        return { title, caption: t`Create puzzles` };
      case 'learn':
        return { title, caption: t`How to play` };
    }
  };
}

function toLauncherAction(
  game: SpaceActionGame,
  action: GameClientAction,
  copy: SpaceActionCopy,
  testId: string
): GameShortcut | null {
  const words = copy(game.mode?.game ?? game.title, action.kind);
  return {
    key: encodeSpaceActionKey(game.id, action.screen),
    gameKey: game.id,
    screen: action.screen,
    title: words.title,
    caption: words.caption,
    testId,
  };
}

function primaryGames(
  games: readonly SpaceActionGame[]
): readonly SpaceActionGame[] {
  const seen = new Set<string>();
  const result: SpaceActionGame[] = [];
  for (const game of games) {
    const family = game.family ?? game.id;
    if (seen.has(family)) continue;
    const primary = games.find((entry) => entry.id === family) ?? game;
    seen.add(family);
    result.push(primary);
  }
  return result;
}

type Candidate = {
  readonly game: SpaceActionGame;
  readonly action: GameClientAction;
};

function offering(
  games: readonly SpaceActionGame[],
  kind: GameQuickActionKind
): readonly Candidate[] {
  return games.flatMap((game) => {
    const action = game.actions?.find((entry) => entry.kind === kind);
    return action === undefined ? [] : [{ game, action }];
  });
}

function recentCandidates(
  games: readonly SpaceActionGame[],
  historyKeys: readonly string[],
  present: number
): readonly Candidate[] {
  const byId = new Map(games.map((game) => [game.id, game]));
  return historyKeys.flatMap((raw) => {
    const parsed = decodeSpaceActionKey(raw);
    if (parsed === null) return [];
    const game = byId.get(parsed.gameId);
    const action = game?.actions?.find(
      (entry) => entry.screen === parsed.screen
    );
    if (game === undefined || action === undefined) return [];
    if (action.kind === 'learn') return [];
    if (action.kind === 'vs-human' && present < 2) return [];
    return [{ game, action }];
  });
}

function togetherCandidates(
  games: readonly SpaceActionGame[],
  recent: readonly Candidate[],
  present: number
): readonly Candidate[] {
  if (present < 2) return [];
  const distance = (game: SpaceActionGame): number =>
    Math.abs((game.players ?? 1) - present);
  return [
    ...recent.filter(({ action }) => action.kind === 'vs-human'),
    ...[...offering(games, 'vs-human')].sort(
      (a, b) => distance(a.game) - distance(b.game)
    ),
  ];
}

function defaultCandidates(
  games: readonly SpaceActionGame[]
): readonly Candidate[] {
  const featured = games.flatMap((game) =>
    (game.actions ?? [])
      .filter((action) => action.featured === true)
      .map((action) => ({ game, action }))
  );
  const kinds: readonly GameQuickActionKind[] = [
    'puzzles',
    'matchmaking',
    'puzzle-packs',
    'vs-bot',
  ];
  return [...featured, ...kinds.flatMap((kind) => offering(games, kind))];
}

export function spaceQuickActions(
  games: readonly SpaceActionGame[],
  present: number,
  historyKeys: readonly string[],
  copy: SpaceActionCopy
): readonly GameShortcut[] {
  const primaries = primaryGames(games);
  const recent = recentCandidates(games, historyKeys, present);
  const picked = new Map<string, GameShortcut>();
  const pick = (candidates: readonly Candidate[], limit: number): void => {
    let taken = 0;
    for (const { game, action } of candidates) {
      if (taken >= limit || picked.size >= MAX_QUICK_ACTIONS) return;
      const family = game.family ?? game.id;
      if (picked.has(family)) continue;
      const built = toLauncherAction(
        game,
        action,
        copy,
        spaceQuickActionTestId(game.id, action.screen)
      );
      if (built === null) continue;
      picked.set(family, built);
      taken += 1;
    }
  };
  if (present === 1) {
    const playable = ({ action }: Candidate) =>
      action.kind === 'puzzle-packs' ||
      (action.kind === 'vs-bot' && !action.requiresConnection);
    pick(recent.filter(playable), MAX_RECENT_PICKS);
    pick(offering(primaries, 'puzzle-packs'), 2);
    pick(offering(primaries, 'vs-bot').filter(playable), MAX_QUICK_ACTIONS);
    return [...picked.values()];
  }
  pick(togetherCandidates(primaries, recent, present), MAX_TOGETHER_PICKS);
  pick(recent, MAX_RECENT_PICKS);
  pick(defaultCandidates(primaries), MAX_QUICK_ACTIONS);
  return [...picked.values()];
}
