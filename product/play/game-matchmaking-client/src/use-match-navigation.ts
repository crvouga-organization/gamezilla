import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { useDenialView } from '@product/permissions-client/denial-surface';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import { useSpacePermissionScope } from '@product/spaces-client/use-space-can';
import { useSpaceRoomStatusField } from '@product/spaces-client/use-space-room-selector';
import { handOverText } from './hand-over-text';
import { matchNavigationState } from './match-navigation-state';
import type { ScreenProps, useMultiplayerScreen } from './multiplayer-screen';
import { multiplayerPlaying } from './use-multiplayer-stage';

const ALLOWED: Decision = { allowed: true, policyVersion: '' };

function useDenial(
  decision: () => Decision | null,
  testId: string
): () => ReturnType<ReturnType<typeof useDenialView>> | undefined {
  const view = useDenialView({
    get decision() {
      return decision() ?? ALLOWED;
    },
    testId,
  });
  return () => {
    const current = decision();
    return current === null || current.allowed ? undefined : view();
  };
}

export function useMultiplayerAccess(
  data: ScreenProps['data'],
  unfinishedLoading: () => boolean
) {
  const { scope, presence } = useSpacePermissionScope(
    () => data.spaceId() ?? ''
  );
  const watch = useDecisionRead(PERMISSION.gameMultiplayerWatch, scope);
  const search = useDecisionRead(PERMISSION.matchmakingView);
  const read = () =>
    !data.standalone() && (data.stored() !== null || !data.seeksForSpace())
      ? watch
      : search;
  const needsUnfinished = () =>
    data.stored() === null &&
    data.search()?.standing !== 'waiting' &&
    data.seeksForSpace();
  const pending = () =>
    data.scopeLoading() ||
    (!data.standalone() && presence().status === 'loading') ||
    read().isLoading() ||
    (needsUnfinished() && unfinishedLoading());
  const denial = useDenial(
    () => (pending() ? null : read().decision()),
    'multiplayer-access-denial'
  );
  return { pending, denial };
}

export function useDevicePending(
  stage: () => string,
  standalone: () => boolean,
  scopeLoading: () => boolean
): () => boolean {
  const session = useSpaceSessionStatus();
  const hasRoom = useHasSpaceRoomSession();
  const synced = useSpaceRoomStatusField('isSynced');
  return () =>
    session?.checking === true ||
    session?.readOnly === true ||
    (standalone()
      ? scopeLoading()
      : hasRoom && stage() === 'idle' && !synced());
}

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
