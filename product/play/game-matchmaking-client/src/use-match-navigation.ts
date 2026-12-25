import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { handOverText } from './hand-over-text';
import { matchNavigationState } from './match-navigation-state';
import type { ScreenProps, useMultiplayerScreen } from './multiplayer-screen';
import { multiplayerPlaying } from './use-multiplayer-stage';

function heldGame(data: ScreenProps['data']) {
  const game = data.game();
  return game === null || computerPlays(game, data.myId()) ? null : game;
}

function searchingHere(data: ScreenProps['data']): boolean {
  return (
    data.search()?.standing === 'waiting' &&
    heldGame(data)?.outcome !== 'ongoing' &&
    data.seeksForSpace()
  );
}

export function useMatchNavigation(
  props: ScreenProps,
  screen: ReturnType<typeof useMultiplayerScreen>
) {
  const { data, controls } = props;
  const sync = useSyncEngine();
  const session = useSpaceSessionStatus();
  return usePlayNavigation(
    () =>
      matchNavigationState({
        game: data.game() ?? null,
        stored: data.stored() ?? null,
        canCommand: !session?.readOnly && !session?.checking,
        participant: data.participant(),
        searching: searchingHere(data),
        seatLeft: screen.game()?.seat === 'left',
        searchId: data.search()?.search_id,
        playing: multiplayerPlaying(screen.stage()),
        online: sync.status().online,
        leaveAction: screen.game()?.leave ?? null,
        manyPlayers: screen.confirm.manyPlayers(),
        resignMessage:
          screen.game()?.seat === 'kept' ? handOverText() : undefined,
        stop: controls.stop,
        onBackFromBoard: props.onBackFromBoard,
        submitLeave: async (action, id) => {
          if (data.rawGame()?.id !== id) return false;
          if (action === 'abort') await controls.abort();
          else await controls.resign();
          return true;
        },
      }),
    { menu: props.onLeave }
  );
}
