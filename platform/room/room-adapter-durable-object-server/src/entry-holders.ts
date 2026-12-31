import {
  type RoomSocketAttachment,
  readRoomSocketAttachment,
  writeRoomSocketAttachment,
} from '@platform/room-adapter-durable-object-shared/socket-attachment';
import type { DurableObjectInstanceState } from '@platform/room-adapter-durable-object-shared/types';
import type {
  EntryHolders,
  HeldEntries,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';

const PEOPLE_WHO_HOLD = 4;
const MAX_HELD_BYTES = 12_000;
const utf8Encoder = new TextEncoder();

type Holder = {
  readonly socket: WebSocket;
  readonly note: RoomSocketAttachment;
};

function notedSockets(sockets: Iterable<WebSocket>): readonly Holder[] {
  return [...sockets].flatMap((socket) => {
    const note = readRoomSocketAttachment(socket);
    return note === null ? [] : [{ socket, note }];
  });
}

function oneForEachPerson(holders: readonly Holder[]): readonly Holder[] {
  const people = new Map<string, Holder>();
  for (const holder of holders)
    if (holder.note.keepsEntries === true)
      people.set(holder.note.identityRaw, holder);
  return [...people.values()].slice(0, PEOPLE_WHO_HOLD);
}

function rewrite({ socket, note }: Holder, held: HeldEntries | null): boolean {
  const { held: _before, ...rest } = note;
  try {
    writeRoomSocketAttachment(socket, held === null ? rest : { ...rest, held });
    return true;
  } catch {
    return false;
  }
}

function release(holders: readonly Holder[]): void {
  for (const holder of holders)
    if (holder.note.held !== undefined) rewrite(holder, null);
}

function holdsMore(a: HeldEntries, b: HeldEntries): number {
  return a.after - b.after || a.entries.length - b.entries.length;
}

export function entryHolders(sockets: () => Iterable<WebSocket>): EntryHolders {
  return {
    hold(held) {
      if (utf8Encoder.encode(JSON.stringify(held)).byteLength > MAX_HELD_BYTES)
        return false;
      const all = notedSockets(sockets());
      const chosen = oneForEachPerson(all);
      release(all.filter((holder) => !chosen.includes(holder)));
      const written = chosen.map((holder) => rewrite(holder, held));
      return written.length > 0 && !written.includes(false);
    },
    release: () => release(notedSockets(sockets())),
    held() {
      const notes = notedSockets(sockets()).flatMap(({ note }) =>
        note.held === undefined ? [] : [note.held]
      );
      return notes.toSorted(holdsMore).at(-1) ?? null;
    },
  };
}

export function noteThatItKeepsEntries(
  ctx: DurableObjectInstanceState,
  connectionId: string
): void {
  for (const { socket, note } of notedSockets(ctx.getWebSockets(connectionId)))
    if (note.connId === connectionId)
      writeRoomSocketAttachment(socket, { ...note, keepsEntries: true });
}
