import { expect, test } from 'bun:test';
import { type Desk, openDesk, settle } from './desk-fixture';
import type { ListName } from './desk-lists';

const SECOND_MS = 1_000;
const CROWD = { returnWithinMs: 100 * SECOND_MS, luck: 0.5 };

async function openAmong(crowd?: typeof CROWD): Promise<Desk> {
  const desk = await openDesk({
    lists: ['cards', 'news'],
    checksEveryMs: 30 * SECOND_MS,
    ...(crowd === undefined ? {} : { crowd }),
  });
  desk.link().open();
  await settle();
  await desk.pass(600 * SECOND_MS);
  return desk;
}

async function hear(desk: Desk, name: ListName, body: string): Promise<void> {
  const { message, topic } = desk.change(name, body, body);
  const { rows: _rows, ...withoutRows } = message;
  desk.link().deliver(topic, withoutRows);
  await settle();
}

// regression: a-message-without-rows-asks-twice
test('news for everybody is asked about at once while only a few are connected', async () => {
  const desk = await openAmong();
  const before = desk.asked.length;
  await hear(desk, 'news', 'first');
  expect(desk.askedSince(before)).toEqual([['news']]);
  await desk.close();
});

// regression: everybody-asks-at-once-when-somebody-publishes
test('in a crowd everybody waits for their turn', async () => {
  const desk = await openAmong(CROWD);
  const before = desk.asked.length;
  await hear(desk, 'news', 'first');
  await desk.pass(49 * SECOND_MS);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.pass(2 * SECOND_MS);
  expect(desk.askedSince(before)).toEqual([['news']]);
  expect(await desk.shows('news')).toEqual(['first']);
  await desk.close();
});

test('in a crowd news that keeps coming is asked about once in five turns', async () => {
  const desk = await openAmong(CROWD);
  const before = desk.asked.length;
  for (let at = 0; at < 10; at += 1) {
    await hear(desk, 'news', `news ${String(at)}`);
    await desk.pass(50 * SECOND_MS);
  }
  expect(desk.askedSince(before)).toEqual([['news']]);
  await desk.pass(60 * SECOND_MS);
  expect(desk.askedSince(before)).toEqual([['news'], ['news']]);
  expect(await desk.shows('news')).toHaveLength(10);
  await desk.close();
});

test('in a crowd news for a few is still asked about at once', async () => {
  const desk = await openAmong(CROWD);
  const before = desk.asked.length;
  await hear(desk, 'cards', 'card');
  expect(desk.askedSince(before)).toEqual([['cards']]);
  await desk.close();
});

test('somebody who wants to see what is new does not wait for their turn', async () => {
  const desk = await openAmong(CROWD);
  await hear(desk, 'news', 'first');
  const before = desk.asked.length;
  await desk.engine().refreshQueries('changed');
  expect(desk.askedSince(before)).toEqual([['news']]);
  await desk.pass(200 * SECOND_MS);
  expect(desk.askedSince(before)).toEqual([['news']]);
  await desk.close();
});
