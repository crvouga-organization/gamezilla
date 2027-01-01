import { t } from '@lingui/core/macro';
import type { RoomError } from '@platform/room-shared/types';
import {
  GameSessionsAttr,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import {
  ChangeTournament,
  type TournamentRequest,
} from '@product/game-session-shared/space-tournament';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  useOptionalLocalSoloSpaces,
  usePromoteSoloSpace,
} from '@product/spaces-client/local-solo-spaces';
import { useSpaceManagement } from '@product/spaces-client/space-management-context';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { useGameSessionCan } from './use-game-session-can';
import type { StandingsProps } from './weekly-route';

function refusal(operation: TournamentRequest['operation'], error: RoomError) {
  if ('reason' in error && error.reason === 'tournament options unavailable')
    return t`These tournament rules are unavailable.`;
  return operation === 'pause' || operation === 'resume'
    ? t`Pairings changed. Check your seat and the Arena timer before trying again.`
    : t`Could not update this tournament. Check the roster and space permissions, then try again.`;
}

export function useTournamentActions(props: StandingsProps) {
  const space = useSpaceRoomSessionId();
  const [, navigate] = useSpaceManagement();
  const host = useGameSessionCan(
    () => space() ?? '',
    () => null,
    PERMISSION.gameSessionCreate
  );
  const { sessions, playing, fixture } = useTournamentGame();
  const changes = useTournamentChanges(props);
  return {
    ...changes,
    host,
    previous: () => sessions().current?.id ?? null,
    fixture,
    share: () => {
      navigate({ area: 'invite', tab: 'people' });
    },
    canPair: () =>
      !!props.onPlayFriends && host() && !playing() && !changes.disabled(),
    playing,
  };
}
export type Actions = ReturnType<typeof useTournamentActions>;

function useTournamentChanges(props: StandingsProps) {
  const space = useSpaceRoomSessionId();
  const rooms = useSpaceOpenRooms();
  const solo = useOptionalLocalSoloSpaces();
  const promote = usePromoteSoloSpace();
  const synced = useSpaceRoomStatusField('isSynced');
  let left = false;
  onCleanup(() => {
    left = true;
  });
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');
  const openingSolo = (operation?: TournamentRequest['operation']) =>
    operation === 'create' && solo?.isActiveLocal(space() ?? '') === true;
  const ready = (operation?: TournamentRequest['operation']) =>
    synced() || openingSolo(operation);
  const disabled = (operation?: TournamentRequest['operation']) =>
    pending() || !ready(operation);
  async function roomFor(
    id: string,
    operation: TournamentRequest['operation']
  ) {
    if (openingSolo(operation)) await promote(id, 'create-tournament');
    if (left || space() !== id) return;
    return rooms.getEntry(id)?.room;
  }
  async function send(payload: TournamentRequest) {
    const id = space();
    if (!id || disabled(payload.operation)) return;
    setPending(true);
    setError('');
    try {
      const room = await roomFor(id, payload.operation);
      if (!room) return;
      const result = await room
        .command(ChangeTournament(payload))
        .wait({ timeoutMs: 15000 });
      if (!left && result.kind === 'committed' && payload.operation === 'pair')
        props.onPlayFriends?.();
      if (result.kind === 'refused')
        setError(refusal(payload.operation, result.error));
      if (result.kind === 'unknown')
        setError(
          t`Update unconfirmed. Check the latest standings before retrying.`
        );
    } catch {
      setError(t`Could not reach the space. Reconnect and try again.`);
    } finally {
      setPending(false);
    }
  }
  return { send, pending, error, ready, disabled };
}

function useTournamentGame() {
  const sessions = useSpaceRoomSelector(GameSessionsAttr.from);
  const playing = createMemo(() => {
    const game = sessions().current;
    return game !== null && !gameSessionTerminal(game);
  });
  const fixture = createMemo(() => {
    const game = sessions().current;
    return game?.status === 'active' ? game.tournamentId : undefined;
  });
  return { sessions, playing, fixture };
}
