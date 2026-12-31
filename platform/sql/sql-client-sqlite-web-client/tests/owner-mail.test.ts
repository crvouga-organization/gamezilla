import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createOwnerMail } from '@platform/sql-client-sqlite-web-client/owner-mail';
import type { RpcOp } from '@platform/sql-client-sqlite-web-shared/rpc';
import { outcomeOf, settle } from './fake-browser';

const LOST = expect.objectContaining({ code: 'E_LEADER_LOST' });
const LAST_LETTERS_MS = 250;

function openMail() {
  const { clock, timers } = createHarnessClock();
  const mail = createOwnerMail(timers);
  const received: string[] = [];
  return {
    clock,
    mail,
    received,
    ask: (op: RpcOp, id: string = op) =>
      outcomeOf(mail.ask({ id, dbName: 'app', op, payload: {} })),
    ownerIs: (name: string): void =>
      mail.ownerIs({
        name,
        deliver: ({ id }) => received.push(`${name}: ${id}`),
      }),
    answer: async (id: string, from?: string): Promise<boolean> => {
      const sender = from === undefined ? {} : { from };
      const isHeard = mail.hear({ id, ok: true, result: null, ...sender });
      await settle();
      return isHeard;
    },
  };
}

test('requests wait for an owner and reach it once, in their order', async () => {
  const { mail, received, ask, ownerIs, answer } = openMail();
  const first = ask('run', 'first');
  ask('query', 'second');
  expect(received).toEqual([]);
  expect(mail.hasOwner()).toBe(false);
  ownerIs('a');
  ownerIs('a');
  ask('run', 'third');
  expect(received).toEqual(['a: first', 'a: second', 'a: third']);
  await answer('first');
  expect(first.value).toBeNull();
});

test('what an owner never touched goes to the next one after its goodbye', async () => {
  const { mail, received, ask, ownerIs, answer } = openMail();
  ownerIs('a');
  const settled = ask('run', 'settled');
  await answer('settled');
  const untouched = ask('run', 'untouched');
  const begun = ask('run', 'begun');
  mail.ownerLeft('a', ['begun']);
  const later = ask('run', 'later');
  await settle();
  expect(settled.value).toBeNull();
  expect(begun.value).toEqual(LOST);
  expect(mail.hasOwner()).toBe(false);

  received.length = 0;
  ownerIs('b');
  expect(received).toEqual(['b: untouched', 'b: later']);
  await answer('untouched');
  expect(untouched.value).toBeNull();
  expect(later.value).toBe('unanswered');
});

test('a commit that the owner before never touched is known to be undone', async () => {
  const { mail, ask, ownerIs } = openMail();
  ownerIs('a');
  const begun = ask('commitTx', 'begun');
  const waiting = ask('commitTx', 'waiting');
  mail.ownerLeft('a', ['begun']);
  await settle();
  expect(begun.value).toEqual(LOST);
  expect(begun.value).not.toHaveProperty('wasUntouched');
  expect(waiting.value).toEqual(LOST);
  expect(waiting.value).toHaveProperty('wasUntouched', true);
});

test('without a goodbye a save fails and what leaves no trace is asked again', async () => {
  const { clock, received, ask, ownerIs } = openMail();
  ownerIs('a');
  const save = ask('run');
  const look = ask('query');
  const statement = ask('txRun');
  received.length = 0;
  ownerIs('b');
  clock.advance(LAST_LETTERS_MS - 1);
  await settle();
  expect(save.value).toBe('unanswered');
  expect(received).toEqual([]);
  clock.advance(1);
  await settle();
  expect(save.value).toEqual(LOST);
  expect(save.value).not.toHaveProperty('wasUntouched');
  expect(statement.value).toEqual(LOST);
  expect(look.value).toBe('unanswered');
  expect(received).toEqual(['b: query']);
});

test('nobody waits for a goodbye that decides nothing', async () => {
  const { received, ask, ownerIs } = openMail();
  ownerIs('a');
  ask('query');
  const statement = ask('txRun');
  received.length = 0;
  ownerIs('b');
  await settle();
  expect(statement.value).toEqual(LOST);
  expect(received).toEqual(['b: query']);
});

// regression: the-next-owner-overtook-the-goodbye
test('a goodbye that the next owner overtook still tells what was never begun', async () => {
  const { clock, mail, received, ask, ownerIs } = openMail();
  ownerIs('a');
  const commit = ask('commitTx');
  const begun = ask('run', 'begun');
  ask('run', 'untouched');
  received.length = 0;
  mail.ownerGone();
  ownerIs('b');
  ask('run', 'later');
  await settle();
  expect(received).toEqual([]);
  mail.ownerLeft('a', ['begun']);
  await settle();
  expect(begun.value).toEqual(LOST);
  expect(begun.value).not.toHaveProperty('wasUntouched');
  expect(commit.value).toHaveProperty('wasUntouched', true);
  expect(received).toEqual(['b: untouched', 'b: later']);
  clock.advance(LAST_LETTERS_MS);
  await settle();
  expect(received).toHaveLength(2);
});

test('the last answer of an owner is heard although the next one overtook it', async () => {
  const { received, ask, ownerIs, answer } = openMail();
  ownerIs('a');
  const save = ask('run');
  received.length = 0;
  ownerIs('b');
  expect(await answer('run', 'a')).toBe(true);
  expect(save.value).toBeNull();
  expect(received).toEqual([]);
});

test('the late answer of an owner is not taken for that of the next one', async () => {
  const { received, ask, ownerIs, answer } = openMail();
  ownerIs('a');
  const begin = ask('beginTx');
  ownerIs('b');
  expect(received).toEqual(['a: beginTx', 'b: beginTx']);
  expect(await answer('beginTx', 'a')).toBe(false);
  expect(begin.value).toBe('unanswered');
  expect(await answer('beginTx', 'b')).toBe(true);
  expect(begin.value).toBeNull();
});

test('the late goodbye of an earlier owner changes nothing', async () => {
  const { mail, received, ask, ownerIs } = openMail();
  ownerIs('a');
  ownerIs('b');
  const save = ask('run');
  mail.ownerLeft('a', []);
  await settle();
  expect(mail.hasOwner()).toBe(true);
  expect(save.value).toBe('unanswered');
  expect(received).toEqual(['b: run']);
});

test('a request that nobody answers in time is not asked again', async () => {
  const { clock, received, ask, ownerIs } = openMail();
  const save = ask('run');
  clock.advance(30_000);
  await settle();
  expect(save.value).toEqual(expect.objectContaining({ code: 'E_TIMEOUT' }));
  ownerIs('a');
  expect(received).toEqual([]);
});

test('a page that gives up refuses all that waits, and says why', async () => {
  const { mail, received, ask, ownerIs } = openMail();
  ownerIs('a');
  const sent = ask('run', 'sent');
  const look = ask('query', 'look');
  mail.ownerLeft('a', ['sent', 'look']);
  const waiting = ask('run', 'waiting');
  received.length = 0;
  mail.giveUp(new Error('the disk is full'));
  await settle();
  expect(sent.value).toEqual(LOST);
  expect(look.value).toMatchObject({ message: 'the disk is full' });
  expect(waiting.value).toMatchObject({ message: 'the disk is full' });
  ownerIs('b');
  expect(received).toEqual([]);
});

test('a page that gives up does not know whether a sent save was carried out', async () => {
  const { clock, mail, ask, ownerIs } = openMail();
  ownerIs('a');
  const save = ask('run');
  ownerIs('b');
  const later = ask('run', 'later');
  mail.giveUp(new Error('the disk is full'));
  await settle();
  expect(save.value).toEqual(LOST);
  expect(later.value).toMatchObject({ message: 'the disk is full' });
  expect(clock.pendingOneShotCount()).toBe(0);
});
