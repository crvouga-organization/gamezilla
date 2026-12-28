import { expect, test } from 'bun:test';
import { createWriteOrder, type StatementOrder } from '../src/write-order';

const TURNS = 20;

async function settle(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
}

function openOrder() {
  const order = createWriteOrder();
  const started: string[] = [];
  const pending = new Map<string, PromiseWithResolvers<string>>();
  const begin = (name: string) => (): Promise<string> => {
    started.push(name);
    const answer = Promise.withResolvers<string>();
    pending.set(name, answer);
    return answer.promise;
  };
  const answerOf = (name: string): PromiseWithResolvers<string> => {
    const answer = pending.get(name);
    if (answer === undefined) throw new Error(`${name} has not started`);
    return answer;
  };
  return {
    started,
    transaction: (name: string) => order.transaction(begin(name)),
    statement: (name: string, how?: StatementOrder) =>
      order.statement(begin(name), how),
    urgent: (name: string) => order.urgent(begin(name)),
    abandonWaiting: () => order.abandonWaiting(new Error('page released')),
    finish: async (name: string) => {
      answerOf(name).resolve(name);
      await settle();
    },
    fail: async (name: string) => {
      answerOf(name).reject(new Error(`${name} failed`));
      await settle();
    },
  };
}

test('starts a write in the same turn when nothing is ahead of it', () => {
  const order = openOrder();
  void order.statement('statement');
  void order.urgent('urgent');
  void order.transaction('transaction');
  expect(order.started).toEqual(['statement', 'urgent', 'transaction']);
});

test('keeps a statement behind every transaction that was asked for first', async () => {
  const order = openOrder();
  void order.transaction('first');
  void order.transaction('second');
  const save = order.statement('save');
  expect(order.started).toEqual(['first']);
  await order.finish('first');
  expect(order.started).toEqual(['first', 'second']);
  await order.finish('second');
  expect(order.started).toEqual(['first', 'second', 'save']);
  await order.finish('save');
  expect(await save).toBe('save');
});

test('sends waiting statements together, and later transactions right behind them', async () => {
  const order = openOrder();
  void order.transaction('first');
  void order.statement('a');
  void order.statement('b');
  void order.transaction('second');
  await order.finish('first');
  expect(order.started).toEqual(['first', 'a', 'b', 'second']);
});

test('goes on after a transaction that failed', async () => {
  const order = openOrder();
  const first = order.transaction('first');
  const save = order.statement('save');
  void first.catch(() => undefined);
  await order.fail('first');
  await expect(first).rejects.toThrow('first failed');
  await order.finish('save');
  expect(await save).toBe('save');
});

test('lets an urgent write pass transactions but not a statement that waits', async () => {
  const order = openOrder();
  void order.transaction('first');
  void order.urgent('passes');
  void order.statement('save');
  void order.transaction('second');
  void order.urgent('waits');
  void order.statement('last');
  expect(order.started).toEqual(['first', 'passes']);
  await order.finish('first');
  expect(order.started).toEqual(['first', 'passes', 'save', 'second', 'waits']);
  await order.finish('second');
  expect(order.started.at(-1)).toBe('last');
});

test('lets an urgent write pass a waiting statement that may be overtaken', async () => {
  const order = openOrder();
  void order.transaction('first');
  void order.statement('bookkeeping', { mayBeOvertaken: true });
  void order.urgent('urgent');
  expect(order.started).toEqual(['first', 'urgent']);
  await order.finish('first');
  expect(order.started).toEqual(['first', 'urgent', 'bookkeeping']);
});

test('holds later writes back until a statement can be sent', async () => {
  const order = openOrder();
  const ready = Promise.withResolvers<void>();
  void order.statement('prepared', { readyAfter: ready.promise });
  void order.statement('save');
  void order.urgent('urgent');
  await settle();
  expect(order.started).toEqual([]);
  ready.reject(new Error('the statement is wrong'));
  await settle();
  expect(order.started).toEqual(['prepared', 'save', 'urgent']);
});

test('refuses what still waits when the page lets go, and does not hold back what comes afterwards', async () => {
  const order = openOrder();
  void order.transaction('first');
  const waiting = [
    order.transaction('second'),
    order.statement('save'),
    order.urgent('urgent'),
  ];
  order.abandonWaiting();
  void order.transaction('later');
  void order.statement('last');
  expect(order.started).toEqual(['first', 'later']);
  for (const answer of await Promise.allSettled(waiting))
    expect(answer).toMatchObject({
      status: 'rejected',
      reason: { message: 'page released' },
    });
  await order.finish('first');
  expect(order.started).toEqual(['first', 'later']);
  await order.finish('later');
  expect(order.started).toEqual(['first', 'later', 'last']);
});

test('tells a transaction that already runs, and none that comes afterwards, when the page lets go', () => {
  const order = createWriteOrder();
  const seen: AbortSignal[] = [];
  const watch = (letGo: AbortSignal): Promise<void> => {
    seen.push(letGo);
    return Promise.resolve();
  };
  void order.transaction(watch);
  order.abandonWaiting(new Error('page released'));
  void order.transaction(watch);
  expect(seen.map(({ aborted }) => aborted)).toEqual([true, false]);
  expect(seen[0]?.reason).toMatchObject({ message: 'page released' });
});

test('is empty again when everything is done', async () => {
  const order = openOrder();
  void order.transaction('first');
  void order.statement('save');
  await order.finish('first');
  await order.finish('save');
  void order.transaction('second');
  expect(order.started).toEqual(['first', 'save', 'second']);
});
