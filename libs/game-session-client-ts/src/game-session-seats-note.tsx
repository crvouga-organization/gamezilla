import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  gameSessionSeatedPeople,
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
      return id && synced() && sync.status().online
        ? gameSessionSeatsNote(id, games())
        : null;
    },
    (note) => {
      if (note === null) return;
      const key = JSON.stringify(note);
      if (key === noted) return;
      const send = () => {
        noted = key;
        void client.mutate(noteGameSessionSeatsMutation, note);
      };
      const current = games();
      const game = current.current ?? current.history.at(-1);
      const lead =
        game === undefined ? undefined : gameSessionSeatedPeople(game)[0];
      if (timers === undefined || lead === undefined || lead === myId()) {
        send();
        return;
      }
      const handle = timers.setTimeout(send, 1_500);
      onCleanup(() => timers.clearTimeout(handle));
    }
  );
  return null;
}
