import { describe, expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  AddOne,
  ClaimOutOfTime,
  ClaimRoom,
  gameRoomModule,
  Move,
  readTally,
  StartMatch,
  TakeOne,
  TurnAway,
} from '@platform/room-harness/game-room';
import type { RoomEffectHandler } from '@platform/room-shared/handler';
import type { LiveRoomRuntime } from '@platform/room-shared/runtime';
import type { RoomEffect, RoomState } from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import fc from 'fast-check';
import { BatchRoomStorage } from './batch-room-storage';
import {
  addOneCommand,
  connection,
  connectPerson,
  framesOfKind,
  type StartServerOpts,
  startServer,
} from './server-rig';

const WISHES = [
  'one more',
  'one less',
  'claim the room',
  'turn black away',
  'start a match',
  'make a move',
  'claim the time',
  'something unknown',
  'no message at all',
] as const;
type Wish = (typeof WISHES)[number];

const PAYLOADS: Readonly<Record<Wish, unknown>> = {
  'one more': AddOne({}),
  'one less': TakeOne({}),
  'claim the room': ClaimRoom({}),
  'turn black away': TurnAway({ person: 'black' }),
  'start a match': StartMatch({ whiteMs: 10_000, blackMs: 10_000 }),
  'make a move': Move({}),
  'claim the time': ClaimOutOfTime({ player: 'white' }),
  'something unknown': { type: 'game-room-cmd/teleport', payload: {} },
  'no message at all': 'garbage',
};

type Command = {
  readonly id: string;
  readonly ts: number;
  readonly payload: unknown;
};

const wishes = fc.constantFrom(...WISHES);

function commandsOf(made: readonly Wish[], label: string): readonly Command[] {
  return made.map((wish, index) => ({
    id: `${label}-${String(index + 1)}`,
    ts: 1,
    payload: PAYLOADS[wish],
  }));
}

function single(command: Command) {
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.command, ...command };
}

function batch(commands: readonly Command[]) {
  return { v: WIRE_VERSION, kind: ROOM_WIRE_KIND.commands, commands };
}

async function roomWith(opts: Omit<StartServerOpts, 'storage'> = {}) {
  const storage = new BatchRoomStorage();
  const effects: RoomEffect[] = [];
  const keep: RoomEffectHandler = {
    apply: (effect) => {
      effects.push(effect);
      return true;
    },
  };
  const rig = await startServer({ storage, effectHandlers: [keep], ...opts });
  connectPerson(rig, 'white');
  connectPerson(rig, 'black');
  const send = (frame: unknown): Promise<void> =>
    rig.server.peer('white', 'white').receive(frame);
  const heard = (person: string): readonly unknown[] =>
    connection(rig, person).frames;
  const state = (): RoomState => rig.server.getCommittedState();
  return { storage, effects, send, heard, state };
}

function verdictsIn(frames: readonly unknown[]): Record<string, unknown> {
  const verdicts: Record<string, unknown> = {};
  for (const raw of frames) {
    const frame = parseServerToClientWire(raw);
    if (frame?.kind === 'rejected') verdicts[frame.commandId] = frame.error;
    if (frame?.kind !== 'committed') continue;
    if (frame.commandId !== undefined)
      verdicts[frame.commandId] = frame.entries;
    let from = 0;
    for (const { id, events } of frame.commands ?? []) {
      verdicts[id] = frame.entries.slice(from, from + events);
      from += events;
    }
  }
  return verdicts;
}

function eventsIn(frames: readonly unknown[]): readonly unknown[] {
  return frames.flatMap((raw) => {
    const frame = parseServerToClientWire(raw);
    return frame?.kind === 'committed' ? frame.entries : [];
  });
}

describe('several commands in one message', () => {
  test('mean the same as the commands sent one after another, for the room, the sender and everyone else', async () => {
    await assertProperty(
      'a batch equals its commands one by one',
      fc.asyncProperty(
        fc.array(wishes, { maxLength: 4 }),
        fc.array(wishes, { minLength: 1, maxLength: 12 }),
        async (answersLost, waiting) => {
          const known = commandsOf(answersLost, 'known');
          const commands = [...known, ...commandsOf(waiting, 'new')];
          const oneByOne = await roomWith();
          const together = await roomWith();
          for (const room of [oneByOne, together])
            for (const command of known) await room.send(single(command));
          for (const command of commands) await oneByOne.send(single(command));
          await together.send(batch(commands));
          expect(together.state()).toEqual(oneByOne.state());
          expect(together.storage.entries).toEqual(oneByOne.storage.entries);
          expect(together.storage.dedup).toEqual(oneByOne.storage.dedup);
          expect(together.effects).toEqual(oneByOne.effects);
          expect(verdictsIn(together.heard('white'))).toEqual(
            verdictsIn(oneByOne.heard('white'))
          );
          expect(eventsIn(together.heard('black'))).toEqual(
            eventsIn(oneByOne.heard('black'))
          );
        }
      )
    );
  });

  test('are saved once and told once', async () => {
    const room = await roomWith();
    await room.send(
      batch(commandsOf(['one more', 'one more', 'one less'], 'c'))
    );
    expect(room.storage.saves).toEqual([['c-1', 'c-2', 'c-3']]);
    for (const person of ['white', 'black'])
      expect(framesOfKind(room.heard(person), 'committed')).toHaveLength(1);
    expect(readTally(room.state())).toBe(1);
  });
});

describe('several commands in one message that meet trouble', () => {
  test.each(['before it was saved', 'after it was saved'] as const)(
    'reach nobody when the save fails %s, and count once when they are sent again',
    async (interruption) => {
      const room = await roomWith();
      const commands = commandsOf(
        ['claim the room', 'claim the room', 'one more', 'one more'],
        'c'
      );
      room.storage.interruption = interruption;
      await expect(room.send(batch(commands))).rejects.toThrow('the');
      for (const person of ['white', 'black'])
        expect(verdictsIn(room.heard(person))).toEqual({});
      expect(room.storage.dedup.get('c-2')).toBeUndefined();
      await room.send(batch(commands));
      expect(readTally(room.state())).toBe(2);
      expect(room.storage.entries.map(({ seq }) => seq)).toEqual([1, 2, 3]);
      const verdicts = verdictsIn(room.heard('white'));
      expect(Object.keys(verdicts).sort()).toEqual([
        'c-1',
        'c-2',
        'c-3',
        'c-4',
      ]);
      expect(room.storage.dedup.get('c-2')?.kind).toBe('rejected');
    }
  );

  test('do not wait for one whose permission cannot be read: it is told nothing and can be sent again', async () => {
    let reachable = false;
    const room = await roomWith({
      authorize: async (_identity, _topic, command) => {
        if (command.id === 'c-2' && !reachable)
          throw new Error('permissions cannot be read');
        return { ok: true };
      },
    });
    const commands = commandsOf(['one more', 'one more', 'one more'], 'c');
    await expect(room.send(batch(commands))).rejects.toThrow(
      'permissions cannot be read'
    );
    expect(Object.keys(verdictsIn(room.heard('white')))).toEqual([
      'c-1',
      'c-3',
    ]);
    expect(readTally(room.state())).toBe(2);
    reachable = true;
    await room.send(batch(commands));
    expect(readTally(room.state())).toBe(3);
  });
});

test('several commands in one message are each decided on what a live game has seen while one is running', async () => {
  const decided: { on: number; seen: number }[] = [];
  let seen = 0;
  const running: LiveRoomRuntime<RoomState, Message, string> = {
    projectState: (state) => ({ ...state }),
    receiveSignal: () => null,
    stateChanged: (state) => {
      seen = readTally(state);
    },
    dispose: () => undefined,
  };
  const room = await roomWith({
    module: {
      ...gameRoomModule,
      live: { start: () => running },
      decide: (state, command, identity) => {
        decided.push({ on: readTally(state), seen });
        return gameRoomModule.decide(state, command, identity);
      },
    },
  });
  await room.send(batch(commandsOf(['one more', 'one more'], 'c')));
  expect(decided).toEqual([
    { on: 0, seen: 0 },
    { on: 1, seen: 1 },
  ]);
});

test('a message that names one command twice, or a reserved id, is ignored as a whole', async () => {
  const room = await roomWith();
  const [one] = commandsOf(['one more'], 'c');
  await room.send(batch([one, one].filter((item) => item !== undefined)));
  await room.send(
    batch([
      ...commandsOf(['one more'], 'c'),
      { id: 'presence:1:1', ts: 1, payload: AddOne({}) },
    ])
  );
  expect(room.storage.dedup.size).toBe(0);
  await room.send(addOneCommand('c-1'));
  expect(readTally(room.state())).toBe(1);
});
