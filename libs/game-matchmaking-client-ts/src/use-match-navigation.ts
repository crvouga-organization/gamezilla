import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { matchNavigationState } from './match-navigation-state';
import type { ScreenProps, useMultiplayerScreen } from './multiplayer-screen';
import { multiplayerPlaying } from './use-multiplayer-stage';

function searchingHere(data: ScreenProps['data']): boolean {
  return (
    data.search()?.standing === 'waiting' &&
    data.game()?.outcome !== 'ongoing' &&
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
        searchId: data.search()?.search_id,
        playing: multiplayerPlaying(screen.stage()),
        online: sync.status().online,
        leaveAction: screen.game()?.leave ?? null,
        manyPlayers: screen.confirm.manyPlayers(),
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
