import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { createPatientTransport } from '@platform/room-client/patient-transport';
import { RoomClient } from '@platform/room-client/room-client';
import {
  AddOne,
  gameRoomModule,
  readTally,
} from '@platform/room-harness/game-room';
import { MAX_COMMANDS_PER_FRAME } from '@platform/room-shared/bounds';
import type { RoomActor, RoomState } from '@platform/room-shared/types';
import {
  parseClientToServerWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
  type WireCommand,
} from '@platform/room-shared/wire';
import { ACTOR, committed, tallyEntry, welcome } from './client-rig';
import { FakeTransport } from './fake-transport';
import { CountingClientStorage } from './memory-storage';

export const PHONE = { id: ACTOR.id, clientId: 'phone' } as const;
export const VISITOR = { id: 'bob', clientId: 'bobs-tab' } as const;

function attentionDouble() {
  const listeners = new Set<(event: string) => void>();
  let foreground = true;
  return {
    port: {
      isForeground: () => foreground,
      subscribe: (heard: (event: string) => void) => {
        listeners.add(heard);
        return () => {
          listeners.delete(heard);
        };
      },
    },
    listeners: () => listeners.size,
    turn(to: 'background' | 'foreground') {
      foreground = to === 'foreground';
      for (const heard of [...listeners]) heard(to);
    },
  };
}

function messagesIn(wire: FakeTransport): readonly (readonly WireCommand[])[] {
  return wire.sent.flatMap((raw) => {
    const frame = parseClientToServerWire(raw);
    if (frame?.kind === ROOM_WIRE_KIND.commands) return [frame.commands];
    if (frame?.kind !== ROOM_WIRE_KIND.command) return [];
    const { v: _version, kind: _kind, ...command } = frame;
    return [[command]];
  });
}

async function openPatiently(storage: CountingClientStorage) {
  const time = createHarnessClock();
  const attention = attentionDouble();
  const wire = new FakeTransport();
  let ids = 0;
  const room = await RoomClient.open<RoomState, Message, Message, string>({
    topic: 't',
    module: gameRoomModule,
    storage,
    transport: createPatientTransport({
      inner: wire,
      clientId: ACTOR.clientId,
      clock: time.clock,
      timers: time.timers,
      attention: attention.port,
    }),
    identity: ACTOR.id,
    clock: time.clock,
    timers: time.timers,
    createId: () => `id-${String(++ids)}`,
  });
  return { attention, room, time, wire };
}

export async function openLoneRoom(storage = new CountingClientStorage()) {
  const { attention, room, time, wire } = await openPatiently(storage);
  let confirmed = 0;
  const present = (...others: readonly RoomActor[]) =>
    wire.deliver({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: [ACTOR, ...others],
    });
  return {
    room,
    wire,
    storage,
    attention,
    pass: (ms: number) => time.clock.advance(ms),
    timers: () => time.clock.pendingOneShotCount(),
    change: () => room.command(AddOne({})),
    changes(count: number) {
      for (let made = 0; made < count; made += 1) room.command(AddOne({}));
    },
    messages: () => messagesIn(wire).map((group) => group.map(({ id }) => id)),
    waits: () =>
      messagesIn(wire).map((group) => group.map(({ waitedMs }) => waitedMs)),
    waiting: () => room.diagnostics.pendingIds(),
    tally: () => readTally(room.state.read()),
    present,
    enter(...others: readonly RoomActor[]) {
      wire.deliver({
        ...welcome([], confirmed),
        fromSeq: confirmed,
        commandsPerFrame: MAX_COMMANDS_PER_FRAME,
      });
      present(...others);
    },
    confirm() {
      for (const id of messagesIn(wire)
        .flat()
        .map((command) => command.id))
        if (room.diagnostics.pendingIds().includes(id)) {
          confirmed += 1;
          wire.deliver(committed([tallyEntry(confirmed, ACTOR.id, 1)], id));
        }
    },
  };
}

export type LoneRoom = Awaited<ReturnType<typeof openLoneRoom>>;
