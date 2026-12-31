import { expect, test } from 'bun:test';
import { type Desk, type DeskOptions, openDesk, settle } from './desk-fixture';
import { BOARD } from './desk-lists';

const GRACE_MS = 1_000;
const LONG_ENOUGH_MS = 8 * GRACE_MS;

async function connect(desk: Desk): Promise<void> {
  desk.link().open();
  await settle();
  await desk.pass(LONG_ENOUGH_MS);
}

async function openWithLink(options: DeskOptions): Promise<Desk> {
  const desk = await openDesk(options);
  await connect(desk);
  return desk;
}

// regression: a-lost-notice-was-forgotten-with-the-next-one
test('the change of a lost notice is read as soon as a later one shows the gap, whatever that one is about', async () => {
  const desk = await openWithLink({ lists: ['notes', 'names'] });
  const before = desk.asked.length;
  desk.change('notes', 'note', 'lost on the way');
  const { topic, message } = desk.change('names', 'name', 'live');
  desk.link().deliver(topic, message);
  await desk.pass(3 * GRACE_MS);
  expect(desk.askedSince(before).flat()).toContain('notes');
  expect(await desk.shows('notes')).toEqual(['lost on the way']);
  expect(await desk.shows('names')).toEqual(['live']);
  await desk.close();
});

test('a notice that was overtaken leaves nothing out, and is asked about once', async () => {
  const desk = await openWithLink({ lists: ['cards'] });
  const before = desk.asked.length;
  const late = desk.change('cards', 'first', 'overtaken');
  const early = desk.change('cards', 'second', 'live');
  for (const { topic, message } of [early, late])
    desk.link().deliver(topic, message);
  await desk.pass(3 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([['cards']]);
  expect(await desk.shows('cards')).toEqual(['live', 'overtaken']);
  await desk.close();
});

test('an app that was just opened does not take the first number it hears for a gap', async () => {
  const desk = await openDesk({ lists: ['cards'] });
  for (const id of ['one', 'two', 'three']) desk.change('cards', id, id);
  await connect(desk);
  const before = desk.asked.length;
  const { topic, message } = desk.change('cards', 'four', 'four');
  desk.link().deliver(topic, message);
  await desk.pass(3 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  expect(await desk.shows('cards')).toEqual(['four', 'one', 'three', 'two']);
  await desk.close();
});

test('a notice the server gives again is read once, by whoever missed it', async () => {
  const desk = await openWithLink({ lists: ['notes', 'cards'] });
  const before = desk.asked.length;
  desk.change('cards', 'card', 'announced to nobody');
  const giveAgain = async () => {
    desk.link().deliver(BOARD, {
      pushSeq: desk.office.numberOf(BOARD),
      checkpoint: '9',
    });
    await desk.pass(3 * GRACE_MS);
    return desk.askedSince(before);
  };
  expect(await giveAgain()).toEqual([['cards']]);
  expect(await desk.shows('cards')).toEqual(['announced to nobody']);
  expect(await giveAgain()).toEqual([['cards']]);
  await desk.close();
});
