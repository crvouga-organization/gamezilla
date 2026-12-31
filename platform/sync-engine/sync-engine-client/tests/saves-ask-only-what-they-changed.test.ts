import { expect, test } from 'bun:test';
import { type Desk, type DeskOptions, openDesk, settle } from './desk-fixture';
import { askColleague, saveNote } from './desk-lists';

const GRACE_MS = 1_000;
const CHECK_MS = 30_000;
const DECLARED = { lists: ['notes', 'cards'] } as const;

async function openWithLink(options: DeskOptions = {}): Promise<Desk> {
  const desk = await openDesk(options);
  desk.link().open();
  await settle();
  await desk.pass(2 * GRACE_MS);
  return desk;
}

async function loadCardsSlowly(desk: Desk): Promise<() => void> {
  desk.link().lose();
  desk.change('cards', 'card', 'from the board');
  const answer = desk.server.holdAnswers();
  desk.link().open();
  await settle();
  await desk.pass(2 * GRACE_MS);
  return answer;
}

test('my own save asks for nothing once the server has repeated it', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  await desk.save(saveNote);
  await desk.echo();
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  expect(await desk.shows('notes')).toEqual(['mine']);
  await desk.close();
});

test('a save repeated before it was confirmed asks for nothing either', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  const confirm = desk.server.holdSaves();
  await desk.save(saveNote);
  await desk.echo();
  confirm();
  await settle();
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  expect(await desk.shows('notes')).toEqual(['mine']);
  await desk.close();
});

test('a save the server never repeated is asked for at the next checks', async () => {
  const desk = await openWithLink({ ...DECLARED, checksEveryMs: CHECK_MS });
  const before = desk.asked.length;
  await desk.save(saveNote);
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  await desk.pass(2 * CHECK_MS);
  expect(desk.askedSince(before)).toEqual([['notes']]);
  await desk.close();
});

test('what only the server knows about a save arrives as a message', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  await desk.save(askColleague);
  await desk.echo();
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([]);
  expect(await desk.shows('notes')).toEqual(['from a colleague']);
  await desk.close();
});

// regression: every-save-asks-again-for-what-is-loading
test('a save leaves the lists that are loading alone when it cannot have changed them', async () => {
  const desk = await openWithLink();
  const before = desk.asked.length;
  const answer = await loadCardsSlowly(desk);
  expect(desk.askedSince(before)).toEqual([['cards', 'tags']]);

  await desk.save(askColleague);
  await desk.echo();
  answer();
  await settle();
  await desk.pass(5 * GRACE_MS);

  expect(desk.askedSince(before)).toEqual([['cards', 'tags'], ['tags']]);
  expect(await desk.shows('cards')).toEqual(['from the board']);
  await desk.close();
});

test('a list that is loading is asked again when the save may have changed it', async () => {
  const desk = await openWithLink(DECLARED);
  const before = desk.asked.length;
  desk.link().lose();
  desk.change('notes', 'note', 'read before the save');
  const answer = desk.server.holdAnswers();
  desk.link().open();
  await settle();
  await desk.pass(2 * GRACE_MS);
  await desk.save(askColleague);
  answer();
  await settle();
  await desk.pass(5 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([['notes'], ['notes']]);
  expect(await desk.shows('notes')).toEqual([
    'from a colleague',
    'read before the save',
  ]);
  await desk.close();
});

// regression: every-request-for-news-asks-again-for-what-is-on-its-way
test('asking for news while a question is being prepared asks once', async () => {
  const desk = await openWithLink(DECLARED);
  const before = desk.asked.length;
  desk.change('cards', 'card', 'news');
  void desk.engine().refreshQueries('changed');
  for (let turn = 0; turn < 300; turn += 1) {
    await Promise.resolve();
    void desk.engine().refreshQueries('changed');
  }
  await settle();
  await desk.pass(3 * GRACE_MS);
  expect(desk.askedSince(before)).toEqual([['cards']]);
  expect(await desk.shows('cards')).toEqual(['news']);
  await desk.close();
});

test('asking for news over a connection that cannot look asks for everything', async () => {
  const desk = await openWithLink({ ...DECLARED, answersLooks: false });
  const before = desk.asked.length;
  await desk.engine().refreshQueries('changed');
  await settle();
  expect(desk.askedSince(before)).toEqual([['cards', 'notes']]);
  await desk.close();
});
