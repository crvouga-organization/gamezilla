import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { KeyValueClientRoomStorage } from '@platform/room-client/storage';
import type { LogEntry } from '@platform/room-shared/types';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

const NO_ENTRIES: readonly LogEntry[] = [];

export function loadStoredSpaceLog(
  kv: Kv,
  spaceId: string
): Promise<readonly LogEntry[]> {
  const { committed, queue } = keyValueRoomClientKeywords(spaceId);
  return new KeyValueClientRoomStorage(kv, committed, queue)
    .loadCommitted()
    .then(
      ({ entries }) => entries,
      () => NO_ENTRIES
    );
}

export function useStoredSpaceLog(
  spaceId: string
): Accessor<readonly LogEntry[]> {
  const kv = useKvOptional();
  const [log, setLog] = createSignal<readonly LogEntry[]>(NO_ENTRIES);
  if (kv === undefined || spaceId.length === 0) return log;
  let alive = true;
  onCleanup(() => {
    alive = false;
  });
  void loadStoredSpaceLog(kv, spaceId).then((entries) => {
    if (alive) setLog(entries);
  });
  return log;
}
