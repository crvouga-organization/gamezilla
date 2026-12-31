import { t } from '@lingui/core/macro';
import {
  GameSessionsAttr,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import {
  ChangeTournament,
  type TournamentRequest,
} from '@product/game-session-shared/space-tournament';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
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

function refusal(operation: TournamentRequest['operation']) {
  return operation === 'pause' || operation === 'resume'
    ? t`Pairings changed. Check your seat and the Arena timer before trying again.`
    : t`Could not update this tournament. Check the roster and space permissions, then try again.`;
}

export function useTournamentActions(props: StandingsProps) {
  const space = useSpaceRoomSessionId();
  const [, navigate] = useSpaceManagement();
  const rooms = useSpaceOpenRooms();
  const synced = useSpaceRoomStatusField('isSynced');
  const host = useGameSessionCan(
    () => space() ?? '',
    () => null,
    PERMISSION.gameSessionCreate
  );
  const { sessions, playing, fixture } = useTournamentGame();
  let left = false;
  onCleanup(() => {
    left = true;
  });
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');
  const disabled = () => !synced() || pending();
  async function send(payload: TournamentRequest) {
    const room = rooms.getEntry(space() ?? '')?.room;
    if (disabled() || !room) return;
    setPending(true);
    setError('');
    try {
      const result = await room
        .command(ChangeTournament(payload))
        .wait({ timeoutMs: 15000 });
      if (!left && result.kind === 'committed' && payload.operation === 'pair')
        props.onPlayFriends?.();
      if (result.kind === 'refused') setError(refusal(payload.operation));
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
  return {
    host,
    previous: () => sessions().current?.id ?? null,
    fixture,
    share: () => {
      navigate({ area: 'people', tab: 'people' });
    },
    canPair: () => !!props.onPlayFriends && host() && !playing() && !disabled(),
    playing,
    send,
    pending,
    error,
    synced,
    disabled,
  };
}
export type Actions = ReturnType<typeof useTournamentActions>;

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
