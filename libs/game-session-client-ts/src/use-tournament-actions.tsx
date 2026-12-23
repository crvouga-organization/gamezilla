import {
  GameSessionsAttr,
  gameSessionTerminal,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  ChangeTournament,
  type TournamentRequest,
} from '@libs/game-session-shared-ts/space-tournament';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useSpaceOpenRooms } from '@libs/spaces-client-ts/space-open-rooms-store';
import { useSpaceRoomSessionId } from '@libs/spaces-client-ts/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@libs/spaces-client-ts/use-space-room-selector';
import { t } from '@lingui/core/macro';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import { useGameSessionCan } from './use-game-session-can';
import type { StandingsProps } from './weekly-route';

function refusal(operation: TournamentRequest['operation']) {
  return operation === 'pause' || operation === 'resume'
    ? t`Pairings changed. Check your seat and the Arena timer before trying again.`
    : t`Could not update this tournament. Check the roster and space permissions, then try again.`;
}

function useTournamentFlags() {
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

export function useTournamentActions(route: () => StandingsProps) {
  const space = useSpaceRoomSessionId();
  const rooms = useSpaceOpenRooms();
  const synced = useSpaceRoomStatusField('isSynced');
  const host = useGameSessionCan(
    () => space() ?? '',
    () => null,
    PERMISSION.gameSessionCreate
  );
  const { sessions, playing, fixture } = useTournamentFlags();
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
        route().onPlayFriends?.();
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
    canPair: () =>
      !!route().onPlayFriends && host() && !playing() && !disabled(),
    playing,
    send,
    pending,
    error,
    synced,
    disabled,
  };
}
export type Actions = ReturnType<typeof useTournamentActions>;
