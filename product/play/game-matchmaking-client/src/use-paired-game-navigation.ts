import { createSteadyEffect } from '@platform/clock-client/steady';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { SHARED_MATCHMAKING_SCREEN } from '@product/game-matchmaking-shared/multiplayer-link';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { isSpaceDetailHref } from '@product/spaces-client/space-routes';
import {
  useGameScreen,
  useOpenSpaceGameScreen,
  useSelectedSpaceGame,
} from '@product/spaces-client/use-game-screen';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import type { MultiplayerData } from './use-multiplayer-data';

type Wait = {
  readonly player: string;
  readonly space: string;
  readonly searchId: string | undefined;
};

/** Follow only the wait shown here. An unrelated unfinished game still uses Return. */
export function usePairedGameNavigation(
  data: MultiplayerData,
  games: Accessor<readonly MultiplayerGame[]>
) {
  const session = useSpaceSessionStatus();
  const href = useOptionalRouter()?.currentHref;
  if (!session || !href) return;
  const rules = useTurnGames();
  const screen = useGameScreen().screen;
  const selected = useSelectedSpaceGame();
  const open = useOpenSpaceGameScreen();
  const canShow = useSpaceCan(
    () => data.spaceId() ?? '',
    PERMISSION.spacesShowScreen
  );
  const wait = createMemo<Wait | null>((before) => {
    const player = data.myId();
    const space = data.spaceId();
    if (
      !space ||
      !isSpaceDetailHref(href(), space) ||
      screen() !== SHARED_MATCHMAKING_SCREEN ||
      selected() !== data.gameId() ||
      session.readOnly ||
      session.checking ||
      !canShow() ||
      !data.seeksForSpace()
    ) return null;
    const raw = data.rawSearch();
    if (data.search()?.standing === 'waiting') {
      const searchId = raw?.standing === 'waiting' ? raw.search_id : undefined;
      return { player, space, searchId };
    }
    return raw?.standing === 'matched' &&
      before?.player === player &&
      before.space === space &&
      (!before.searchId || before.searchId === raw.search_id)
      ? before
      : null;
  });
  createSteadyEffect(
    () => {
      const seen = wait();
      const row = data.rawSearch();
      if (!seen || row?.standing !== 'matched') return;
      if (row.space_id && row.space_id !== seen.space) return;
      const game = games().find((item) => item.id === row.match_id);
      if (
        game?.outcome !== 'ongoing' ||
        multiplayerSideOf(game, seen.player) === null ||
        computerPlays(game, seen.player)
      ) return;
      const id = findPositionRules(rules, game.fen)?.id;
      return id !== data.gameId() ? id : undefined;
    },
    (id) => {
      if (id) open(id, SHARED_MATCHMAKING_SCREEN);
    }
  );
}
