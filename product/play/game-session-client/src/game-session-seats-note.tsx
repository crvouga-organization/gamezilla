import { useOptionalTimers } from '@platform/clock-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  gameSessionSeatedPeople,
  gameSessionSeatsNote,
  type NoteGameSessionSeats,
  noteGameSessionSeatsMutation,
} from '@product/game-session-app-module-shared/game-session-seats';
import {
  type GameSessions,
  GameSessionsAttr,
} from '@product/game-session-shared/game-session-state';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import { createEffect, createMemo } from 'solid-js';

type DueNote = {
  readonly note: NoteGameSessionSeats;
  readonly key: string;
  readonly atOnce: boolean;
};

function tellsAtOnce(games: GameSessions, myId: string): boolean {
  const game = games.current ?? games.history.at(-1);
  const lead =
    game === undefined ? undefined : gameSessionSeatedPeople(game)[0];
  return lead === undefined || lead === myId;
}

function useDueNote(): () => DueNote | null {
  const games = useSpaceRoomSelector(GameSessionsAttr.from);
  const spaceId = useSpaceRoomSessionId();
  const synced = useSpaceRoomStatusField('isSynced');
  const sync = useSyncEngine();
  const myId = useMyId();
  return createMemo<DueNote | null>(
    () => {
      const id = spaceId();
      if (!id || !synced() || !sync.status().online) return null;
      const note = gameSessionSeatsNote(id, games());
      if (note === null) return null;
      return {
        note,
        key: JSON.stringify(note),
        atOnce: tellsAtOnce(games(), myId()),
      };
    },
    {
      equals: (before, after) =>
        before?.key === after?.key && before?.atOnce === after?.atOnce,
    }
  );
}

export function GameSessionSeatsNote(): null {
  const client = useMutationClient();
  const timers = useOptionalTimers();
  let noted = '';
  createEffect(useDueNote(), (due) => {
    if (due === null || due.key === noted) return;
    const send = () => {
      noted = due.key;
      void client.mutate(noteGameSessionSeatsMutation, due.note);
    };
    if (timers === undefined || due.atOnce) {
      send();
      return;
    }
    const handle = timers.setTimeout(send, 1_500);
    return () => timers.clearTimeout(handle);
  });
  return null;
}
