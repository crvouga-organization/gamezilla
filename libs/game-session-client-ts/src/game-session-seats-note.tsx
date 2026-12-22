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
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { type SeatsNoteDue, useSendSeatsNote } from './use-send-seats-note';

export function GameSessionSeatsNote(): null {
  const games = useSpaceRoomSelector(GameSessionsAttr.from);
  const spaceId = useSpaceRoomSessionId();
  const synced = useSpaceRoomStatusField('isSynced');
  const sync = useSyncEngine();
  const client = useMutationClient();
  const myId = useMyId();
  const latest = (): SeatsNoteDue | null => {
    const id = spaceId();
    if (!id || !synced() || !sync.status().online) return null;
    const { current, history } = games();
    const note = gameSessionSeatsNote(id, games());
    const game = current ?? history.at(-1);
    if (note === null || game === undefined) return null;
    const lead = gameSessionSeatedPeople(game)[0];
    return { note, leads: lead === undefined || lead === myId() };
  };
  useSendSeatsNote(latest, (note) => {
    void client.mutate(noteGameSessionSeatsMutation, note);
  });
  return null;
}
