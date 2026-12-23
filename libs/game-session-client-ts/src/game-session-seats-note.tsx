import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  type GameSessions,
  GameSessionsAttr,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  gameSessionSeatedPeople,
  gameSessionSeatsNote,
  type NoteGameSessionSeats,
  noteGameSessionSeatsMutation,
} from '@libs/game-session-sub-shared-ts/game-session-seats';
import { useSpaceRoomSessionId } from '@libs/spaces-client-ts/space-room-context';
import {
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@libs/spaces-client-ts/use-space-room-selector';
import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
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
