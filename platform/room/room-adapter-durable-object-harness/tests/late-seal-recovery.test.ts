import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { DurableObjectRoomStorage } from '@platform/room-adapter-durable-object-shared/storage';
import type { HeldEntries } from '@platform/room-adapter-durable-object-shared/unsaved-tail';
import { MemoryKv } from './memory-kv';
import {
  confirmed,
  play,
  playInTurn,
  savedLog,
  turns,
  twoPhones,
} from './turns';

const saved = async (world: Parameters<typeof savedLog>[0]) =>
  (await savedLog(world)).length;

test('restores an unopposed room-sealed move after the ten-second settle and sleep', async () => {
  const { world, alice, bob, phones } = await twoPhones();
  await playInTurn(world, phones, 4);
  bob.link.loseWhatComes();
  await play(world, alice);
  const originalTs = alice.room.history.read().at(-1)?.ts;
  expect(phones.map(confirmed)).toEqual([5, 4]);
  await world.crash();
  await world.reconnect(bob);
  await world.pass(10_000);
  await world.sleep();
  expect(await saved(world)).toBe(4);
  await world.reconnect(alice);
  expect(await saved(world)).toBe(5);
  expect((await savedLog(world)).at(-1)?.ts).toBe(originalTs);
  expect(phones.map(confirmed)).toEqual([5, 5]);
  expect(alice.room.history.read()).toEqual(bob.room.history.read());
  expect(world.failures).toEqual([]);
});

test('an empty commit after settle clears the late seal', async () => {
  const kv = new MemoryKv();
  let held: HeldEntries | null = null;
  const options = {
    holders: {
      hold: (next: HeldEntries) => {
        held = structuredClone(next);
        return true;
      },
      release: () => {
        held = null;
      },
      held: () => (held === null ? null : structuredClone(held)),
    },
    createKey: () => 'seal-key-late',
  };
  const topic = 'turns:late';
  const entry = (seq: number) => ({
    seq,
    ts: 1_000 + seq,
    event: { type: asKeyword('turns/played'), payload: { at: seq - 1 } },
  });
  const first = new DurableObjectRoomStorage(kv, turns.name, options);
  await first.commitCommands(
    topic,
    [{ commandId: 'c1', entries: [entry(1)] }],
    { mayWait: true }
  );
  await first.commitCommands(
    topic,
    [{ commandId: 'c2', entries: [entry(2)] }],
    { mayWait: true }
  );
  const sealed = present(await first.unsaved.read(topic), 'sealed entry');
  held = null;
  const settled = new DurableObjectRoomStorage(kv, turns.name, options);
  await settled.unsaved.missingSince(topic, 10_000);
  await settled.unsaved.settle(topic);
  await settled.commitCommands(topic, [{ commandId: 'noop', entries: [] }], {
    mayWait: false,
  });
  expect(await settled.unsaved.takeBack(topic, sealed)).toBe('refused');
  const reopened = new DurableObjectRoomStorage(kv, turns.name, options);
  expect(await reopened.unsaved.takeBack(topic, sealed)).toBe('refused');
});
