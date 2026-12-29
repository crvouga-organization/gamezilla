import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createMessageNamespace,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import { defineRoom, type RoomDefinition } from '@platform/room-shared/module';
import {
  type LogEntry,
  ROOM_ERROR_TYPE,
  type RoomState,
} from '@platform/room-shared/types';
import { type Phone, RoomObjectWorld } from './room-object-world';

export const TOPIC = 'turns:one';

type Move = {
  readonly at: number;
  readonly ends: boolean;
  readonly note?: string;
};

const messages = createMessageNamespace('turns');
const isMove = (value: unknown): value is Move =>
  isPlainRecord(value) &&
  typeof value['at'] === 'number' &&
  typeof value['ends'] === 'boolean';
const Play = messages('play', isMove);
export const Played = messages('played', isMove);
const MOVES = asKeyword('turns/moves');

export function movesIn(state: RoomState): number {
  const moves = state[MOVES];
  return typeof moves === 'number' ? moves : 0;
}

type Turns = RoomDefinition<RoomState, Message, Message, string>;

const definition: Turns = {
  name: 'turns',
  initial: () => ({ [MOVES]: 0 }),
  groupedSaves: {
    mayWait: (event) => Played.is(event) && !event.payload.ends,
    keepers: () => ['alice', 'bob'],
  },
  decide(state, { payload }) {
    if (Play.is(payload) && payload.payload.at === movesIn(state))
      return { ok: true, events: [Played(payload.payload)] };
    return {
      ok: false,
      error: { type: ROOM_ERROR_TYPE.conflict, reason: 'not this move' },
    };
  },
  reduce: (state, event) =>
    Played.is(event) ? { ...state, [MOVES]: movesIn(state) + 1 } : state,
};

export const turns = defineRoom(definition);

export function turnsFor(schemaVersion: string) {
  return defineRoom({ ...definition, connections: { schemaVersion } });
}

export async function twoPhones(extra: Partial<Turns> = {}) {
  const world = new RoomObjectWorld(
    defineRoom({ ...definition, ...extra }),
    TOPIC
  );
  const version = extra.connections?.schemaVersion ?? '';
  const alice = await world.enter('alice', { version });
  const bob = await world.enter('bob', { version });
  world.kv.rowsWritten = 0;
  return { world, alice, bob, phones: [alice, bob] as const };
}

export function lastWord(
  world: RoomObjectWorld,
  at: number,
  how: {
    readonly id?: string;
    readonly isLast?: boolean;
    readonly mayBegin?: boolean;
  } = {}
): Promise<Response> {
  const { id = 'last-word', ...options } = { isLast: true, ...how };
  const payload = Play({ at, ends: true });
  return world.serve({
    operation: 'send',
    commandId: id,
    payload,
    ...options,
  });
}

type HowToPlay = Partial<Pick<Move, 'ends' | 'note'>>;

export function sendMove(phone: Phone, how: HowToPlay = {}): void {
  const at = movesIn(phone.room.state.read());
  phone.room.command(Play({ at, ends: false, ...how }));
}

export async function play(
  world: RoomObjectWorld,
  phone: Phone,
  how: HowToPlay = {}
): Promise<void> {
  sendMove(phone, how);
  await world.settle();
}

export async function playInTurn(
  world: RoomObjectWorld,
  phones: readonly [Phone, Phone],
  moves: number
): Promise<void> {
  const [white, black] = phones;
  for (let move = 0; move < moves; move += 1)
    await play(world, move % 2 === 0 ? white : black);
}

export function savedLog(world: RoomObjectWorld): Promise<LogEntry[]> {
  return new DurableObjectRoomStorage(world.kv, turns.name).loadEventsAfter(
    TOPIC,
    0
  );
}

export const confirmed = ({ room }: Phone): number =>
  movesIn(room.confirmed.read());
