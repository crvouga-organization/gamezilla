import {
  useClock,
  useOptionalTimers,
  useOptionalVisibilityPort,
} from '@platform/clock-client/solid';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useAccountDevices } from '@product/auth-client/use-account-devices';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  type DueSeatsNote,
  dueSeatsNote,
  noteGameSessionSeatsMutation,
  type SeatsTold,
} from '@product/game-session-app-module-shared/game-session-seats';
import {
  type GameSessions,
  GameSessionsAttr,
  gameSessionSeatedPeople,
} from '@product/game-session-shared/game-session-state';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomSendWaiting,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import { type Accessor, createEffect, createMemo, onCleanup } from 'solid-js';

const SOON_MS = 1_000;
const PAUSE_MS = 5_000;

type SeatRow = {
  readonly game_session_id: string;
  readonly under_way: boolean | number;
  readonly updated_at: string;
};

function useSeatsTold(
  spaceId: Accessor<string | null>,
  myId: Accessor<string>
): Accessor<SeatsTold | null | undefined> {
  const seats = createQuery(
    () => sql<SeatRow>`
      SELECT game_session_id, under_way, updated_at FROM chess_game_session_seats
      WHERE owner_id = ${myId()} AND space_id = ${spaceId() ?? ''}
        AND deleted_at IS NULL
      ORDER BY id LIMIT 1`
  );
  return createMemo(() => {
    if (seats.isLoading()) return undefined;
    const row = seats.rows()[0];
    return row === undefined
      ? null
      : {
          gameSessionId: row.game_session_id,
          underWay: Boolean(row.under_way),
          toldAt: Date.parse(row.updated_at),
        };
  });
}

function useWatchedGame(
  games: Accessor<GameSessions>,
  myId: Accessor<string>
): Accessor<string | null> {
  return createMemo<string | null>((seen) => {
    const { current } = games();
    if (current?.status !== 'active') return seen ?? null;
    return gameSessionSeatedPeople(current).includes(myId())
      ? null
      : current.id;
  });
}

function useDueNote(): Accessor<DueSeatsNote | null> {
  const games = useSpaceRoomSelector(GameSessionsAttr.from);
  const spaceId = useSpaceRoomSessionId();
  const synced = useSpaceRoomStatusField('isSynced');
  const sync = useSyncEngine();
  const clock = useClock();
  const myId = useMyId();
  const told = useSeatsTold(spaceId, myId);
  const watched = useWatchedGame(games, myId);
  return createMemo<DueSeatsNote | null>(
    () => {
      const id = spaceId();
      const known = told();
      if (!id || known === undefined) return null;
      if (!synced() || !sync.status().online) return null;
      return dueSeatsNote({
        spaceId: id,
        games: games(),
        me: myId(),
        told: known,
        watched: watched(),
        now: clock.now(),
      });
    },
    { equals: (before, after) => keyOf(before) === keyOf(after) }
  );
}

function keyOf(due: DueSeatsNote | null | undefined): string {
  return JSON.stringify(due ?? null);
}

export function GameSessionSeatsNote(): null {
  const client = useMutationClient();
  const timers = useOptionalTimers();
  const visibility = useOptionalVisibilityPort();
  const sendWaiting = useSpaceRoomSendWaiting();
  const { devices } = useAccountDevices(useMyId());
  const due = useDueNote();
  const playsElsewhere = createMemo(() => devices().length > 1);
  let noted = '';
  let onLeaving: (() => void) | null = null;
  const tell = (told: DueSeatsNote): void => {
    noted = keyOf(told);
    onLeaving = null;
    void client.mutate(noteGameSessionSeatsMutation, told.note);
  };
  createEffect(
    () => ({ next: due(), elsewhere: playsElsewhere() }),
    ({ next, elsewhere }) => {
      onLeaving = null;
      if (next === null || keyOf(next) === noted) return;
      if (next.when === 'when leaving') {
        if (elsewhere) onLeaving = () => tell(next);
        return;
      }
      sendWaiting();
      if (
        next.when === 'soon' &&
        !next.note.underWay &&
        next.note.people.length > 1
      )
        return tell(next);
      const wait = next.when === 'soon' ? SOON_MS : PAUSE_MS;
      const handle = timers?.setTimeout(() => tell(next), wait);
      return () => timers?.clearTimeout(handle);
    }
  );
  if (visibility !== undefined)
    onCleanup(
      visibility.subscribe(() => {
        if (!visibility.isVisible()) onLeaving?.();
      })
    );
  onCleanup(() => onLeaving?.());
  return null;
}
