import { createSteadyEffect } from '@platform/clock-client/steady';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import {
  LINKED_MULTIPLAYER_PARAM,
  SHARED_MATCHMAKING_SCREEN,
} from '@product/game-matchmaking-shared/multiplayer-link';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  SpaceModeGameContext,
  type SpaceModeGameContextValue,
} from '@product/spaces-client/game-setup-mode';
import {
  isSpaceDetailHref,
  spaceGameHref,
} from '@product/spaces-client/space-routes';
import {
  useGameScreen,
  useSelectedSpaceGame,
} from '@product/spaces-client/use-game-screen';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, useContext } from 'solid-js';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import type { MultiplayerData } from './use-multiplayer-data';

type Wait = {
  readonly player: string;
  readonly space: string;
  readonly searchId: string | undefined;
};

export function pairedGameHref(space: string, game: string) {
  return spaceGameHref(space, game, { [LINKED_MULTIPLAYER_PARAM]: '1' });
}

function waitingSearchId(data: MultiplayerData) {
  const raw = data.rawSearch();
  return raw?.standing === 'waiting' ? raw.search_id : undefined;
}

function followWait(
  data: MultiplayerData,
  space: string,
  before: Wait | null | undefined
): Wait | null {
  const player = data.myId();
  const raw = data.rawSearch();
  if (raw?.standing !== 'matched' && data.search()?.standing === 'waiting') {
    const searchId = waitingSearchId(data);
    return { player, space, searchId };
  }
  if (before?.player !== player || before.space !== space) return null;
  if (!raw && !before.searchId) return before;
  if (raw?.standing !== 'matched') return null;
  return !before.searchId || before.searchId === raw.search_id ? before : null;
}

function followStoppingWait(
  data: MultiplayerData,
  space: string,
  before: Wait | null | undefined,
  searchId: string | null
): Wait | null {
  if (
    !searchId ||
    before?.searchId !== searchId ||
    before.player !== data.myId() ||
    before.space !== space
  )
    return null;
  const row = data.rawSearch();
  if (!row) return before;
  return row.search_id === searchId &&
    (row.standing === 'waiting' || row.standing === 'matched')
    ? before
    : null;
}

function useSyncDisplayedMatch(args: {
  readonly data: MultiplayerData;
  readonly rules: ReturnType<typeof useTurnGames>;
  readonly onFind: (space: string) => boolean;
  readonly modeGame: SpaceModeGameContextValue | null;
  readonly router: NonNullable<ReturnType<typeof useOptionalRouter>>;
}): void {
  createSteadyEffect(
    () => {
      const space = args.data.spaceId();
      if (!space || !args.onFind(space)) return undefined;
      const game = args.data.game();
      const player = args.data.myId();
      if (
        game === null ||
        multiplayerSideOf(game, player) === null ||
        (game.outcome === 'ongoing' && computerPlays(game, player))
      )
        return undefined;
      const id = findPositionRules(args.rules, game.fen)?.id;
      if (!id || id === args.data.gameId()) return undefined;
      return { space, id };
    },
    (match) => {
      if (!match) return;
      if (args.modeGame?.onSelectGame !== undefined)
        args.modeGame.onSelectGame(match.id);
      else args.router.replace(pairedGameHref(match.space, match.id));
    }
  );
}

export function usePairedGameNavigation(
  data: MultiplayerData,
  games: Accessor<readonly MultiplayerGame[]>,
  optimistic: OptimisticMatchmaking | undefined
) {
  const session = useSpaceSessionStatus();
  const router = useOptionalRouter();
  const href = router?.currentHref;
  if (!session || !router || !href) return;
  const rules = useTurnGames();
  const modeGame = useContext(SpaceModeGameContext);
  const screen = useGameScreen().screen;
  const selected = useSelectedSpaceGame();
  const canShow = useSpaceCan(
    () => data.spaceId() ?? '',
    PERMISSION.spacesShowScreen
  );
  const onFind = (space: string) =>
    isSpaceDetailHref(href(), space) &&
    screen() === SHARED_MATCHMAKING_SCREEN &&
    selected() === data.gameId() &&
    !session.readOnly &&
    !session.checking &&
    canShow() &&
    data.seeksForSpace();
  const wait = createMemo<Wait | null>((before) => {
    const space = data.spaceId();
    if (!space || !onFind(space)) return null;
    const local = optimistic?.search();
    return local?.kind === 'stopping'
      ? followStoppingWait(data, space, before, local.stoppedSearchId)
      : followWait(data, space, before);
  });
  createSteadyEffect(
    () => {
      const seen = wait();
      const row = data.rawSearch();
      if (!seen || row?.standing !== 'matched') return undefined;
      if (row.space_id && row.space_id !== seen.space) return undefined;
      const game = games().find((item) => item.id === row.match_id);
      if (
        game?.outcome !== 'ongoing' ||
        multiplayerSideOf(game, seen.player) === null ||
        computerPlays(game, seen.player)
      )
        return undefined;
      const id = findPositionRules(rules, game.fen)?.id;
      if (!id || id === data.gameId()) return undefined;
      return pairedGameHref(seen.space, id);
    },
    (destination) => {
      if (destination) router.replace(destination);
    }
  );
  useSyncDisplayedMatch({ data, rules, onFind, modeGame, router });
}
