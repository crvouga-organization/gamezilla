import { useMyId } from '@product/auth-client/use-current-user';
import {
  ContentTrailAttr,
  ShowContentTrail,
} from '@product/game-puzzle-shared/content-trail-selection';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@product/spaces-client/use-space-room-selector';
import {
  type NavigationState,
  useNavigationState,
} from '@platform/ui-semantic-client/semantic-navigation';
import type { Accessor } from 'solid-js';

export function pickContentTrail(
  shared: string | null | undefined,
  local: string | undefined
): string | undefined {
  if (shared === undefined) return local;
  return shared ?? undefined;
}

export function useContentTrailState(
  gameId: Accessor<string>
): NavigationState {
  const local = useNavigationState('puzzle-trail');
  if (!useHasSpaceRoomSession()) return local;
  const myId = useMyId();
  const trails = useSpaceRoomSelector(ContentTrailAttr.byPerson.from);
  const dispatch = useSpaceRoomDispatch();
  return {
    value: () => pickContentTrail(trails()[myId()]?.[gameId()], local.value()),
    set: (next) => {
      local.set(next);
      dispatch(ShowContentTrail({ game: gameId(), trail: next ?? null }));
    },
  };
}
