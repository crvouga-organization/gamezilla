import { useClock, useTimers } from '@platform/clock-client/solid';
import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useMyId } from '@product/auth-client/use-current-user';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { gameSessionCreatorRefusal } from '@product/game-session-shared/game-session-refusal';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { usePrepareSpaceCommand } from '@product/spaces-client/space-module-context';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  SpaceField,
  useSpaceColumn,
} from '@product/spaces-client/use-space-column';
import { useSpaceHostConnection } from '@product/spaces-client/use-space-host-connection';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createSignal, onCleanup } from 'solid-js';
import { confirmGameSessionChoice } from './confirm-game-session-choice';
import { gameSessionHostKnownAbsent } from './game-session-host-absence';
import { useGameSessionCan } from './use-game-session-can';

function useHostRefusal(): (choice: GameSessionChoice) => string {
  const rooms = useSpaceOpenRooms();
  const spaceId = useSpaceRoomSessionId();
  const hostConnection = useSpaceHostConnection();
  const hostId = useSpaceColumn(() => spaceId() ?? '', SpaceField.hostMemberId);
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const connected = useSpaceRoomStatusField('isConnected');
  const hasRoster = useSpaceRoomStatusField('hasRoster');
  const myId = useMyId();
  const engine = useSyncEngine();
  return (choice: GameSessionChoice): string => {
    const hostAbsent = gameSessionHostKnownAbsent({
      connected: connected(),
      hasRoster: hasRoster(),
      hostId: hostId.value(),
      myId: myId(),
      roster: roster(),
    });
    if (
      !engine.status().online ||
      !(hostAbsent || hostConnection() === 'host-offline')
    )
      return '';
    const snapshot = rooms.getEntry(spaceId() ?? '')?.room.state.read();
    return (
      gameSessionCreatorRefusal(
        snapshot === undefined ? null : GameSessionsAttr.from(snapshot).current,
        choice,
        myId()
      ) || 'the host is offline'
    );
  };
}

function currentGameSession(
  rooms: ReturnType<typeof useSpaceOpenRooms>,
  spaceId: string | null | undefined
) {
  const snapshot = rooms.getEntry(spaceId ?? '')?.room.state.read();
  return snapshot === undefined
    ? null
    : GameSessionsAttr.from(snapshot).current;
}

function useMayRunLocally(
  scope: () => string
): (operation: GameSessionChoice['operation']) => boolean {
  const game = useSpaceRoomSelector(
    (state) => GameSessionsAttr.from(state).current
  );
  const canCreate = useGameSessionCan(
    scope,
    game,
    PERMISSION.gameSessionCreate
  );
  const canRunLocal = useGameSessionCan(
    scope,
    game,
    PERMISSION.gameSessionRunLocal
  );
  return (operation) =>
    operation === 'create' || operation === 'rematch'
      ? canCreate()
      : canRunLocal();
}

function useFirstConnectionArriving(): () => boolean {
  const engine = useSyncEngine();
  const metRoom = useSpaceRoomStatusField('hasSyncedState');
  return () => engine.status().online && !metRoom();
}

export function useGameSessionCommand(
  chooseLocal?: (choice: GameSessionChoice) => Promise<void> | null
) {
  const rooms = useSpaceOpenRooms();
  const spaceId = useSpaceRoomSessionId();
  const timers = useTimers();
  const clock = useClock();
  const rules = useTurnGames();
  const myId = useMyId();
  const mayRunLocally = useMayRunLocally(() => spaceId() ?? '');
  const hostRefusal = useHostRefusal();
  const prepare = usePrepareSpaceCommand();
  const [error, setError] = createSignal('');
  const [settled, setSettled] = createSignal(0);
  const [submitting, setSubmitting] = createSignal(false);
  const [waiting, setWaiting] = createSignal(false);
  const arriving = useFirstConnectionArriving();
  const pending = new Set<() => void>();
  onCleanup(() => {
    for (const cancel of pending) cancel();
  });
  const send = async (choice: GameSessionChoice): Promise<string | null> => {
    setError('');
    const reason = hostRefusal(choice);
    if (reason !== '') {
      setError(reason);
      setSettled((value) => value + 1);
      throw explained(reason);
    }
    try {
      setSubmitting(true);
      return await confirmGameSessionChoice(
        {
          room: rooms.getEntry(spaceId() ?? '')?.room,
          timers,
          clock,
          mayRunLocally,
          pending,
          rules,
          actor: myId(),
          prepare: (state, payload) => prepare(state, payload, clock.now()),
          ...(chooseLocal === undefined ? {} : { chooseLocal }),
          onWaiting: () => setWaiting(true),
          arriving,
        },
        choice
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'choice failed');
      throw cause;
    } finally {
      setWaiting(false);
      setSubmitting(false);
      setSettled((value) => value + 1);
    }
  };
  const current = () => currentGameSession(rooms, spaceId());
  return { send, current, error, settled, submitting, waiting, arriving };
}
