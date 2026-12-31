import { expect, test } from 'bun:test';
import { type Desk, openDesk, settle } from './desk-fixture';
import { closeCards, closeNotes, type ListName } from './desk-lists';

const GRACE_MS = 1_000;
const CHECK_MS = 30_000;
const MOMENTS = 24;

async function openWithLink(
  lists: readonly ListName[] = ['notes', 'cards']
): Promise<Desk> {
  const desk = await openDesk({ lists, checksEveryMs: CHECK_MS });
  desk.link().open();
  await settle();
  await desk.pass(2 * GRACE_MS);
  return desk;
}

async function arrives(desk: Desk, name: ListName, id: string): Promise<void> {
  const { topic, message } = desk.change(name, id, 'open');
  desk.link().deliver(topic, message);
  await settle();
}

// regression: waiting-change-spoils-later-rows
test('a note that arrives before my change is confirmed gets its own content back', async () => {
  const desk = await openWithLink();
  await arrives(desk, 'notes', 'early');
  const before = desk.asked.length;
  const confirm = desk.server.holdSaves();
  await desk.save(closeNotes);
  await desk.echo();
  await arrives(desk, 'notes', 'late');
  expect(await desk.shows('notes')).toEqual(['closed', 'closed']);
  confirm();
  await settle();
  expect(await desk.shows('notes')).toEqual(['closed', 'open']);
  await desk.pass(5 * CHECK_MS);
  expect(await desk.shows('notes')).toEqual(['closed', 'open']);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.close();
});

test('so does a note that arrives after a change that found nothing to do', async () => {
  const desk = await openWithLink();
  const confirm = desk.server.holdSaves();
  await desk.save(closeNotes);
  await arrives(desk, 'notes', 'late');
  expect(await desk.shows('notes')).toEqual(['closed']);
  confirm();
  await settle();
  expect(await desk.shows('notes')).toEqual(['open']);
  await desk.close();
});

test('it does not matter how close to the confirmation the note arrives', async () => {
  for (let moment = 0; moment < MOMENTS; moment += 1) {
    const desk = await openWithLink();
    await arrives(desk, 'notes', 'early');
    const confirm = desk.server.holdSaves();
    await desk.save(closeNotes);
    await desk.echo();
    confirm();
    for (let turn = 0; turn < moment; turn += 1) await Promise.resolve();
    await arrives(desk, 'notes', 'late');
    await desk.pass(GRACE_MS);
    const shown = await desk.shows('notes');
    expect({ moment, shown }).toEqual({ moment, shown: ['closed', 'open'] });
    await desk.close();
  }
});

test('a card the save says nothing about is asked for once', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  const confirm = desk.server.holdSaves();
  await desk.save(closeCards);
  await arrives(desk, 'cards', 'late');
  confirm();
  await desk.pass(5 * CHECK_MS);
  expect(await desk.shows('cards')).toEqual(['open']);
  expect(desk.askedSince(before)).toEqual([['cards']]);
  await desk.close();
});

test('a refused change gives back a note it met only later', async () => {
  const desk = await openWithLink();
  const confirm = desk.server.holdSaves();
  desk.server.refuseSaves();
  await desk.save(closeNotes);
  await arrives(desk, 'notes', 'late');
  confirm();
  await settle();
  await desk.pass(GRACE_MS);
  expect(await desk.shows('notes')).toEqual(['open']);
  await desk.close();
});

test('a refused change keeps a new note that only a closed list shows', async () => {
  const desk = await openWithLink(['pinned']);
  await arrives(desk, 'notes', 'mine');
  const before = desk.asked.length;
  const confirm = desk.server.holdSaves();
  desk.server.refuseSaves();
  await desk.save(closeNotes);
  await arrives(desk, 'notes', 'late');
  confirm();
  await settle();
  expect(desk.askedSince(before)).toEqual([['pinned']]);
  expect(await desk.shows('notes')).toHaveLength(2);

  const list = desk.engine().subscribeQuery('notes', {});
  await settle();
  expect(await desk.shows('notes')).toEqual(['open', 'open']);
  list.unsubscribe();
  await desk.close();
});
