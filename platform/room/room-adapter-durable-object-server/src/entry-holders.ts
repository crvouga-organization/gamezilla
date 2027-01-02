import {
  encodeHeldEntriesV2,
  type HeldEntriesV2,
  type RoomSocketAttachment,
  readRoomSocketAttachment,
  readRoomSocketHeader,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type {
  EntryHolders,
  HeldEntries,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import {
  LEGACY_UNSAVED_ENTRIES,
  MAX_UNSAVED_ENTRIES,
} from '@platform/room-shared/unsaved';

const PEOPLE_WHO_HOLD = 4;
const MAX_HELD_BYTES = 12_000;

type Holder = {
  readonly socket: WebSocket;
  readonly note: Omit<RoomSocketAttachment, 'held'>;
  readonly hasHeld: boolean;
};

function notedSockets(sockets: Iterable<WebSocket>): readonly Holder[] {
  return [...sockets].flatMap((socket) => {
    const header = readRoomSocketHeader(socket);
    return header === null ? [] : [{ socket, ...header }];
  });
}

function oneForEachPerson(
  holders: readonly Holder[],
  requireKeeper = true
): readonly Holder[] {
  const people = new Map<string, Holder>();
  for (const holder of holders)
    if (!requireKeeper || holder.note.keepsEntries === true)
      people.set(holder.note.identityRaw, holder);
  return [...people.values()].slice(0, PEOPLE_WHO_HOLD);
}

function rewrite(
  { socket, note }: Holder,
  held: HeldEntriesV2 | null
): boolean {
  try {
    writeRoomSocketAttachment(socket, held === null ? note : { ...note, held });
    return true;
  } catch {
    return false;
  }
}

function release(holders: readonly Holder[]): void {
  for (const holder of holders) if (holder.hasHeld) rewrite(holder, null);
}

function holdsMore(a: HeldEntries, b: HeldEntries): number {
  return a.after - b.after || a.entries.length - b.entries.length;
}

function writeHeld(
  all: readonly Holder[],
  chosen: readonly Holder[],
  held: HeldEntries
): boolean {
  const bytes = encodeHeldEntriesV2(held);
  if (bytes.byteLength > MAX_HELD_BYTES) return false;
  const encoded: HeldEntriesV2 = { v: 2, bytes };
  release(all.filter((holder) => !chosen.includes(holder)));
  const written = chosen.map((holder) => rewrite(holder, encoded));
  return written.length > 0 && !written.includes(false);
}

export function entryHolders(sockets: () => Iterable<WebSocket>): EntryHolders {
  return {
    hold(held) {
      const connected = [...sockets()];
      const all = notedSockets(connected);
      if (
        held.entries.length > LEGACY_UNSAVED_ENTRIES &&
        (all.length !== connected.length ||
          all.some(
            ({ note }) =>
              note.keepsEntries !== true ||
              note.entryLimit !== MAX_UNSAVED_ENTRIES
          ))
      )
        return false;
      return writeHeld(all, oneForEachPerson(all), held);
    },
    holdAny(held) {
      const all = notedSockets(sockets());
      return writeHeld(all, oneForEachPerson(all, false), held);
    },
    release: () => release(notedSockets(sockets())),
    held() {
      const notes = [...sockets()].flatMap((socket) => {
        const held = readRoomSocketAttachment(socket)?.held;
        return held === undefined ? [] : [held];
      });
      return notes.toSorted(holdsMore).at(-1) ?? null;
    },
  };
}

export function noteThatItKeepsEntries(
  ctx: DurableObjectInstanceState,
  connectionId: string,
  entryLimit?: number
): void {
  for (const socket of ctx.getWebSockets(connectionId)) {
    const note = readRoomSocketAttachment(socket);
    if (note?.connId === connectionId)
      writeRoomSocketAttachment(socket, {
        ...note,
        keepsEntries: true,
        ...(entryLimit === undefined ? {} : { entryLimit }),
      });
  }
}
