import { CancelScheduleEffect } from '@platform/room-shared/builtin';
import {
  privateEntryView,
  type RoomAudience,
} from '@platform/room-shared/private-events';
import type { RoomConnection } from '@platform/room-shared/room-server-types';
import {
  emitTamperRefusal,
  type RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import type {
  LogEntry,
  RoomEvent,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  type ReturnedEntries,
  type TakenBack,
  type Unsaved,
  type UnsavedStore,
} from '@platform/room-shared/unsaved';
import { hasAuthority, readsHistory } from './room-server-connections';
import type { RoomCommit } from './room-server-ledger';

const FEWEST_KEEPERS = 2;

type GroupedSaves<S extends RoomState> = {
  readonly groupedSaves?: RoomModule<S>['groupedSaves'];
};

export function keepersOf<S extends RoomState>(
  { groupedSaves }: GroupedSaves<S>,
  state: S
): readonly string[] {
  return [...new Set(groupedSaves?.keepers(state))];
}

function areTheyHere(
  keepers: readonly string[],
  connections: ReadonlyMap<string, RoomConnection>
): boolean {
  const authority = hasAuthority(connections);
  const readers = [...connections.values()].filter((connection) =>
    readsHistory(connection, authority)
  );
  const here = new Set(readers.map(({ actor }) => actor.id));
  return (
    keepers.length >= FEWEST_KEEPERS &&
    keepers.every((keeper) => here.has(keeper)) &&
    readers.every((reader) => reader.keepsEntries?.() === true)
  );
}

export function mayWaitToBeSaved<S extends RoomState>(
  module: RoomAudience<RoomEvent> & GroupedSaves<S>,
  room: {
    readonly state: S;
    readonly connections: ReadonlyMap<string, RoomConnection>;
  },
  commits: readonly RoomCommit[]
): boolean {
  const { groupedSaves } = module;
  if (
    groupedSaves === undefined ||
    groupedSaves.mayGroupIn?.(room.state) === false
  )
    return false;
  return (
    areTheyHere(keepersOf(module, room.state), room.connections) &&
    commits.every(
      ({ effects, entries }) =>
        effects.every((effect) => CancelScheduleEffect.is(effect)) &&
        entries.every(({ event }) => groupedSaves.mayWait(event)) &&
        privateEntryView(module, entries) === null
    )
  );
}

export async function takeBackEntries(
  returned: ReturnedEntries,
  room: {
    readonly store: UnsavedStore | undefined;
    readonly topic: string;
    readonly lastSeq: number;
    readonly restoreWith: (entries: readonly LogEntry[]) => Promise<void>;
    readonly onTamper?: RoomTamperSink;
  }
): Promise<TakenBack> {
  if (
    !Number.isSafeInteger(returned.after) ||
    returned.after < 0 ||
    returned.after > room.lastSeq ||
    room.lastSeq - returned.after > MAX_UNSAVED_READ_ENTRIES
  ) {
    emitTamperRefusal(
      {
        code: 'take_back_out_of_bounds',
        layer: 'room-server',
        reason: 'returned entries anchor outside unsaved tail window',
      },
      room.onTamper
    );
    return 'refused';
  }
  const taken = await room.store?.takeBack(room.topic, returned);
  if (taken === 'restored')
    await room.restoreWith(
      returned.entries.filter(({ seq }) => seq > room.lastSeq)
    );
  return taken ?? 'known';
}

export async function unsavedIn(
  store: UnsavedStore | undefined,
  topic: string
): Promise<{ readonly unsaved?: Unsaved }> {
  const waiting = (await store?.read(topic)) ?? null;
  if (waiting === null) return {};
  const { after, ids, seal } = waiting;
  return { unsaved: { after, ids, seal } };
}
