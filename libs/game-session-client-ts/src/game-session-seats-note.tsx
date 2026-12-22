import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  gameSessionSeatNoteReporter,
  gameSessionSeatsNote,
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
import { createEffect, onCleanup } from 'solid-js';

const SECONDARY_SEAT_NOTE_DELAY_MS = 1_500;

export function GameSessionSeatsNote(): null {
  const games = useSpaceRoomSelector(GameSessionsAttr.from);
  const spaceId = useSpaceRoomSessionId();
  const synced = useSpaceRoomStatusField('isSynced');
  const sync = useSyncEngine();
  const client = useMutationClient();
  const myId = useMyId();
  const timers = useOptionalTimers();
  let noted = '';
  createEffect(
    () => {
      const id = spaceId();
      if (!id || !synced() || !sync.status().online) return null;
      const currentGames = games();
      const note = gameSessionSeatsNote(id, currentGames);
      if (note === null) return null;
      const primary = gameSessionSeatNoteReporter(currentGames);
      return {
        note,
        immediate: primary === null || primary === myId(),
      };
    },
    (entry) => {
      if (entry === null) return;
      const key = JSON.stringify(entry.note);
      if (key === noted) return;
      const send = () => {
        if (key === noted) return;
        noted = key;
        void client.mutate(noteGameSessionSeatsMutation, entry.note);
      };
      if (entry.immediate || timers === undefined) {
        send();
        return;
      }
      const handle = timers.setTimeout(send, SECONDARY_SEAT_NOTE_DELAY_MS);
      onCleanup(() => timers.clearTimeout(handle));
    }
  );
  return null;
}
