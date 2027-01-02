import { describe, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createMessageNamespace,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import type { RoomEffect, RoomState } from '@platform/room-shared/types';
import type { RoomObjectWorld } from './room-object-world';
import {
  confirmed,
  lastWord,
  movesIn,
  Played,
  play,
  playInTurn,
  savedLog,
  TOPIC,
  turns,
  twoPhones,
} from './turns';

const MINUTE_MS = 60_000;

const storedKeys = (world: RoomObjectWorld): readonly string[] => [
  ...world.kv.values.keys(),
];

async function receiptOf(answer: Promise<Response>): Promise<unknown> {
  return (await answer).json();
}

describe('a room that hears its last message', () => {
  test('tells everybody, with the moves that waited to be saved, and keeps nothing', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    expect(storedKeys(world)).toHaveLength(1);
    world.kv.rowsWritten = 0;
    expect(await receiptOf(lastWord(world, 5))).toMatchObject({ ok: true });
    expect(phones.map(confirmed)).toEqual([6, 6]);
    expect(storedKeys(world)).toEqual([]);
    expect(world.kv.rowsWritten).toBe(1);
    expect(world.failures).toEqual([]);
  });

  test('changes and writes nothing when the message comes again', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await lastWord(world, 5);
    world.kv.rowsWritten = 0;
    for (let again = 0; again < 3; again += 1) {
      expect(await receiptOf(lastWord(world, 5))).toMatchObject({ ok: true });
      await world.sleep();
    }
    expect(world.kv.rowsWritten).toBe(0);
    expect(phones.map(confirmed)).toEqual([6, 6]);
  });

  test('forgets nothing when it refuses the message', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    expect(await receiptOf(lastWord(world, 4))).toMatchObject({ ok: false });
    expect(phones.map(confirmed)).toEqual([5, 5]);
    await world.leave(...phones);
    expect(await savedLog(world)).toHaveLength(5);
  });

  test('forgets nothing when any other message ends the game', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await lastWord(world, 5, { isLast: false });
    expect(await savedLog(world)).toHaveLength(6);
    expect(phones.map(confirmed)).toEqual([6, 6]);
  });

  test('loses nothing when its storage cannot be emptied, and is empty after the next try', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    const deleteAll = world.kv.deleteAll.bind(world.kv);
    world.kv.deleteAll = () => Promise.reject(new Error('storage is away'));
    await expect(lastWord(world, 5)).rejects.toThrow('storage is away');
    world.kv.deleteAll = deleteAll;
    const carol = await world.enter('carol');
    expect([...phones, carol].map(confirmed)).toEqual([5, 5, 5]);
    await lastWord(world, 5);
    expect([...phones, carol].map(confirmed)).toEqual([6, 6, 6]);
    expect(storedKeys(world)).toEqual([]);
  });
});

describe('a room that was emptied', () => {
  test('is empty for a newcomer and for a phone that comes back, awake or asleep', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await lastWord(world, 5);
    const carol = await world.enter('carol');
    await world.leave(alice);
    await world.sleep();
    await world.reconnect(alice);
    expect([carol, alice].map(confirmed)).toEqual([0, 0]);
    expect(confirmed(bob)).toBe(6);
    await world.leave(alice, bob, carol);
    expect(storedKeys(world)).toEqual([]);
    expect(world.failures).toEqual([]);
  });

  test('stays empty when somebody who was away for the end sends their moves again', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await world.leave(alice);
    await play(world, alice);
    await lastWord(world, 5);
    await world.reconnect(alice);
    expect(phones.map(confirmed)).toEqual([0, 6]);
    expect(movesIn(alice.room.state.read())).toBe(0);
    await world.leave(alice, bob);
    expect(storedKeys(world)).toEqual([]);
    expect(world.failures).toEqual([]);
  });

  test('is not filled again by old news, awake or asleep', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await lastWord(world, 5);
    const oldNews = { id: 'old-news', isLast: false, mayBegin: false };
    for (let again = 0; again < 2; again += 1) {
      const receipt = await receiptOf(lastWord(world, 0, oldNews));
      expect(receipt).toMatchObject({ ok: true });
      expect(storedKeys(world)).toEqual([]);
      await world.sleep();
    }
    expect(phones.map(confirmed)).toEqual([6, 6]);
  });

  test('can start again from nothing', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await lastWord(world, 5);
    await lastWord(world, 0, { id: 'a-new-game', isLast: false });
    expect(await savedLog(world)).toHaveLength(1);
    await world.sleep();
    const carol = await world.enter('carol');
    expect(confirmed(carol)).toBe(1);
    expect(world.failures).toEqual([]);
  });
});

const Rang = createMessageNamespace('turns')('rang', isPlainRecord);
const DUE = asKeyword('turns/due');

function clockOf(state: RoomState): readonly RoomEffect[] {
  const at = state[DUE];
  if (typeof at !== 'number') return [];
  return [ScheduleEffect({ id: 'clock', at, payload: Rang({}) })];
}

function withClock(state: RoomState, event: Message): RoomState {
  const next = turns.reduce(state, event);
  return Played.is(event) && event.payload.note !== undefined
    ? { ...next, [DUE]: Number(event.payload.note) }
    : next;
}

function playersWithAClock() {
  const rang: number[] = [];
  const players = twoPhones({
    decide(state, command, identity) {
      if (Rang.is(command.payload)) {
        rang.push(command.ts);
        return { ok: true, events: [] };
      }
      const decided = turns.decide(state, command, identity);
      if (!decided.ok) return decided;
      const note = String(command.ts + (10 - movesIn(state)) * MINUTE_MS);
      const events = decided.events.map((event) =>
        Played.is(event) ? Played({ ...event.payload, note }) : event
      );
      return {
        ok: true,
        events,
        effects: clockOf(events.reduce(withClock, state)),
      };
    },
    reduce: withClock,
    effects: { recover: clockOf },
  });
  return { rang, players };
}

describe('the timers of a room', () => {
  test('are gone with it, also one the last message starts', async () => {
    const { rang, players } = playersWithAClock();
    const { world, alice, bob } = await players;
    await play(world, alice);
    await play(world, bob);
    expect(world.kv.alarm).toBe(world.clock.now() + 9 * MINUTE_MS);
    await lastWord(world, 2);
    expect(world.kv.alarm).toBeNull();
    expect(storedKeys(world)).toEqual([]);
    await world.pass(20 * MINUTE_MS);
    await world.ring();
    expect(rang).toEqual([]);
    expect(world.failures).toEqual([]);
  });

  test('of a new game ring in time, although the old alarm went with the old game and nobody is there', async () => {
    const { rang, players } = playersWithAClock();
    const { world, alice, bob } = await players;
    await play(world, alice);
    await play(world, bob);
    await lastWord(world, 2);
    await world.leave(alice, bob);
    const carol = await world.enter('carol');
    await play(world, carol);
    const due = world.clock.now() + 10 * MINUTE_MS;
    expect(world.kv.alarm).toBe(due);
    await world.leave(carol);
    await world.sleep();
    await world.pass(10 * MINUTE_MS);
    world.kv.alarm = null;
    await world.ring();
    expect(world.kv.alarm).toBeNull();
    expect(world.failures).toEqual([]);
    expect(rang).toEqual([due]);
  });
});

const hasNames = (
  value: unknown
): value is { readonly present: readonly string[] } =>
  isPlainRecord(value) && Array.isArray(value['present']);
const Here = createMessageNamespace('turns')('here', hasNames);
const Noted = createMessageNamespace('turns')('noted', hasNames);

describe('a room that only gets visitors', () => {
  test('writes them down only once it knows its people', async () => {
    const { world, alice } = await twoPhones({
      decide: (state, command, identity) =>
        Here.is(command.payload)
          ? { ok: true, events: [Noted(command.payload.payload)] }
          : turns.decide(state, command, identity),
      connections: {
        knowsItsPeople: (state) => movesIn(state) > 0,
        presenceCommand: (_state, present) => Here({ present }),
      },
    });
    expect(storedKeys(world)).toEqual([]);
    await play(world, alice);
    const written = (await savedLog(world)).map(({ event }) => event.payload);
    expect(written).toEqual([
      { at: 0, ends: false },
      { present: ['alice', 'bob'] },
    ]);
  });

  test('writes nothing down', async () => {
    const { world, alice, bob } = await twoPhones();
    await world.serve({ operation: 'read' });
    await world.leave(alice, bob);
    await world.sleep();
    await world.serve({ operation: 'read' });
    expect(storedKeys(world)).toEqual([]);
    expect(world.kv.rowsWritten).toBe(0);
  });

  test('has nobody to forget when an account is deleted', async () => {
    const { world, alice } = await twoPhones();
    const erase = { operation: 'erase', identity: 'bob', replacement: 'gone' };
    expect((await world.serve(erase)).ok).toBe(true);
    expect(storedKeys(world)).toEqual([]);
    await play(world, alice);
    expect((await world.serve(erase)).ok).toBe(true);
    expect(await savedLog(world)).toHaveLength(2);
  });
});

test('a room that shares its object with another room does not take that one with it', async () => {
  const { world, phones } = await twoPhones();
  await playInTurn(world, phones, 3);
  for (const other of ['another-room', 'zzz-room']) {
    world.kv.values.set(other, 'still needed');
    const storage = new DurableObjectRoomStorage(world.kv, turns.name);
    await expect(storage.forget()).rejects.toThrow('its storage to itself');
    expect(storedKeys(world)).toHaveLength(2);
    world.kv.values.delete(other);
  }
});

test('a room with only auxiliary keys or an armed alarm cleans up completely on isLast even at seq 0', async () => {
  const { world, alice, bob } = await twoPhones();
  const prefix = `room.do.v3.${String(turns.name)}.`;
  await world.kv.put(`${prefix}reaction-limit.alice`, { count: 2, next: 999 });
  await world.kv.put(`${prefix}topic`, TOPIC);
  await world.kv.setAlarm(world.clock.now() + MINUTE_MS);
  await world.leave(alice, bob);
  await world.sleep();

  const receipt = await receiptOf(lastWord(world, 0));
  expect(receipt).toMatchObject({ ok: true });
  expect(storedKeys(world)).toEqual([]);
  expect(world.kv.alarm).toBeNull();
  expect(world.failures).toEqual([]);
});

test('an empty room with only an armed alarm cancels it on forget without leaking', async () => {
  const { world } = await twoPhones();
  await world.kv.setAlarm(world.clock.now() + MINUTE_MS);
  const storage = new DurableObjectRoomStorage(world.kv, turns.name);
  await storage.forget();
  expect(storedKeys(world)).toEqual([]);
  expect(world.kv.alarm).toBeNull();
});

test('an orphaned saved topic key on an empty idle room is pruned when its alarm rings', async () => {
  const { world, alice, bob } = await twoPhones();
  const topicKey = `room.do.v3.${String(turns.name)}.topic`;
  await world.leave(alice, bob);
  await world.sleep();
  await world.kv.put(topicKey, TOPIC);
  expect(storedKeys(world)).toEqual([topicKey]);

  await world.ring();
  expect(storedKeys(world)).toEqual([]);
  expect(world.kv.alarm).toBeNull();
  expect(world.failures).toEqual([]);
});
