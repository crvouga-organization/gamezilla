import { expect, test } from 'bun:test';
import { type Desk, type DeskOptions, openDesk, settle } from './desk-fixture';

const GRACE_MS = 1_000;
const KEPT_WITHIN_MS = 6_000;
const CHECKS_EVERY_MS = 30_000;
const DECLARED = { lists: ['notes', 'cards'] } as const;

async function connect(desk: Desk): Promise<void> {
  desk.link().open();
  await settle();
  await desk.pass(2 * GRACE_MS);
}

async function openWithLink(options: DeskOptions = {}): Promise<Desk> {
  const desk = await openDesk(options);
  await connect(desk);
  await desk.pass(KEPT_WITHIN_MS);
  return desk;
}

test('a first open asks for each list once', async () => {
  const desk = await openWithLink();
  expect(desk.asked).toEqual([['cards', 'notes', 'tags']]);
  await desk.close();
});

test('a later open with nothing new asks only for the lists that announce no changes', async () => {
  const desk = await openWithLink();
  await desk.reopen();
  const before = desk.asked.length;
  await connect(desk);
  expect(desk.askedSince(before)).toEqual([['tags']]);
  await desk.close();
});

test('a later open asks for the lists something happened to', async () => {
  const desk = await openWithLink(DECLARED);
  await desk.reopen();
  const before = desk.asked.length;
  desk.change('cards', 'card', 'written while away');
  await connect(desk);
  expect(desk.askedSince(before)).toEqual([['cards']]);
  expect(await desk.shows('cards')).toEqual(['written while away']);
  await desk.close();
});

test('a later open without a live connection asks for everything after 3 seconds', async () => {
  const desk = await openWithLink(DECLARED);
  await desk.reopen();
  const before = desk.asked.length;
  await desk.pass(2_750);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.pass(500);
  expect(desk.askedSince(before)).toEqual([['cards', 'notes']]);
  await desk.close();
});

// regression: one-lost-connection-reloads-everything
test('a connection that was lost and is back asks for nothing when nothing changed', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  desk.link().lose();
  await desk.pass(2 * GRACE_MS);
  await connect(desk);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.close();
});

test('a connection that was lost and is back asks for what changed meanwhile', async () => {
  const desk = await openWithLink(DECLARED);
  const before = desk.asked.length;
  desk.link().lose();
  desk.change('notes', 'note', 'written meanwhile');
  await connect(desk);
  expect(desk.askedSince(before)).toEqual([['notes']]);
  expect(await desk.shows('notes')).toEqual(['written meanwhile']);
  await desk.close();
});

test('a change that arrives as a message is shown without asking', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  const { topic, message } = desk.change('cards', 'card', 'live');
  desk.link().deliver(topic, message);
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  expect(await desk.shows('cards')).toEqual(['live']);
  await desk.close();
});

test('a list that notices a change later is asked for at a regular check, not at once', async () => {
  const desk = await openWithLink({
    lists: ['notes', 'names'],
    checksEveryMs: CHECKS_EVERY_MS,
  });
  const before = desk.asked.length;
  const { topic, message } = desk.change('notes', 'note', 'hides a name');
  desk.link().deliver(topic, message);
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.pass(2 * CHECKS_EVERY_MS);
  expect(desk.askedSince(before)).toEqual([['names']]);
  await desk.close();
});

test('any other list that reads what changed is asked for at once', async () => {
  const desk = await openWithLink({
    lists: ['notes', 'labels'],
    checksEveryMs: CHECKS_EVERY_MS,
  });
  const before = desk.asked.length;
  const { topic, message } = desk.change('notes', 'note', 'hides a label');
  desk.link().deliver(topic, message);
  await desk.pass(GRACE_MS);
  expect(desk.askedSince(before)).toEqual([['labels']]);
  await desk.close();
});

// regression: the-first-lost-message-of-a-topic-goes-unnoticed
test('a message that never arrived is made up for when the next one does', async () => {
  const desk = await openWithLink(DECLARED);
  const before = desk.asked.length;
  desk.change('cards', 'first', 'lost on the way');
  const { topic, message } = desk.change('cards', 'second', 'live');
  desk.link().deliver(topic, message);
  await desk.pass(3 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([['cards']]);
  expect(await desk.shows('cards')).toEqual(['live', 'lost on the way']);
  await desk.close();
});

test('coming back to the app looks for news and asks only for what changed', async () => {
  const desk = await openWithLink(DECLARED);
  const before = desk.asked.length;
  desk.setForeground(false);
  desk.change('cards', 'card', 'never announced');
  await desk.pass(GRACE_MS);
  desk.setForeground(true);
  await desk.pass(2 * GRACE_MS);
  expect(desk.link().looks).toContain('now');
  expect(desk.askedSince(before)).toEqual([['cards']]);
  await desk.close();
});
