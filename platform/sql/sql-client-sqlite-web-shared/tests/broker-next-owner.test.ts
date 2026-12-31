import { expect, test } from 'bun:test';
import type { BrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import { createBrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import {
  isDbChanged,
  isRpcRequest,
  isRpcResponse,
} from '@platform/sql-client-sqlite-web-shared/broker-message-guards';
import type { RpcOp } from '@platform/sql-client-sqlite-web-shared/rpc';

type Asked = {
  readonly op: string;
  readonly id: string;
  readonly payload?: unknown;
};

type Page = {
  readonly id: string;
  readonly asked: Asked[];
  readonly answers: Map<string, unknown>;
  readonly heard: string[];
  readonly ask: (op: RpcOp, id?: string, database?: string) => void;
  readonly answer: (request: Asked | undefined, result?: unknown) => void;
  readonly leave: (unsettled?: readonly string[]) => void;
};

const LOST = expect.objectContaining({ code: 'E_LEADER_LOST' });
const LOST_UNTOUCHED = expect.objectContaining({
  code: 'E_LEADER_LOST',
  wasUntouched: true,
});

async function openPage(
  broker: BrokerCore,
  id: string,
  databases: readonly string[] = ['app']
): Promise<Page> {
  const asked: Asked[] = [];
  const answers = new Map<string, unknown>();
  const heard: string[] = [];
  broker.attachPort({
    id,
    postMessage: (message) => {
      if (isRpcResponse(message))
        answers.set(message.id, message.ok ? 'done' : message.error);
      else if (isRpcRequest(message)) asked.push(message);
      else if (isDbChanged(message)) heard.push(message.type);
    },
  });
  const send = (
    op: RpcOp,
    { name = op, database = 'app', payload = {} }: Record<string, unknown> = {}
  ): void =>
    broker.handleMessage(id, { id: name, dbName: database, op, payload });
  for (const database of databases)
    send('connect', { database, payload: { liveness: id } });
  await Promise.resolve();
  await Promise.resolve();
  return {
    id,
    asked,
    answers,
    heard,
    ask: (op, name = op, database = 'app') => send(op, { name, database }),
    answer: (request, result = null) =>
      broker.handleMessage(id, { id: request?.id, ok: true, result }),
    leave: (unsettled) =>
      send('disconnect', { payload: unsettled ? { unsettled } : {} }),
  };
}

async function openPages(databases?: readonly string[]) {
  const vanish = new Map<string, () => void>();
  const later: (() => void)[] = [];
  const broker = createBrokerCore(
    {
      setTimeout: (run) => later.push(run),
      clearTimeout: () => undefined,
      now: () => 0,
    },
    (lock, gone) => {
      vanish.set(lock, gone);
      return true;
    }
  );
  const owner = await openPage(broker, 'owner', databases);
  const next = await openPage(broker, 'next', databases);
  const third = await openPage(broker, 'third', databases);
  return { broker, owner, next, third, vanish, later };
}

const opsOf = ({ asked }: Page): readonly string[] => asked.map(({ op }) => op);

// regression: a-leaving-tab-failed-requests-it-never-began
test('requests that a leaving owner never touched go to the next one in their order', async () => {
  const { owner, next, third } = await openPages();
  third.ask('run', 'first');
  third.ask('query', 'second');
  third.ask('resetDatabase', 'third');
  owner.leave([]);
  expect(opsOf(next)).toEqual(['becomeOwner', 'run', 'query', 'resetDatabase']);
  expect(third.answers.get('first')).toBeUndefined();

  next.answer(next.asked[1]);
  expect(third.answers.get('first')).toBe('done');
  next.answer(next.asked[1]);
  expect(opsOf(third)).toEqual([]);
});

test('a page carries out its own waiting requests when it is the next owner', async () => {
  const { owner, next } = await openPages();
  next.ask('run');
  owner.leave([]);
  expect(opsOf(next)).toEqual(['becomeOwner', 'run']);
  next.answer(next.asked[1]);
  expect(next.answers.get('run')).toBe('done');
});

test('what the leaving owner had begun fails, unless asking again leaves no trace', async () => {
  const { owner, next, third } = await openPages();
  for (const op of ['run', 'query', 'beginTx', 'importBytes'] as const)
    third.ask(op);
  owner.leave(owner.asked.map(({ id }) => id));
  expect(opsOf(next)).toEqual(['becomeOwner', 'query', 'beginTx']);
  expect(third.answers.get('run')).toEqual(LOST);
  expect(third.answers.get('importBytes')).toEqual(LOST);
});

test.each(['an older version', 'nobody any more'] as const)(
  'an owner of %s promises nothing about the saves it was asked for',
  async (which) => {
    const { broker, owner, next, third } = await openPages();
    third.ask('run');
    third.ask('query');
    if (which === 'an older version') owner.leave();
    else broker.detachPort('owner');
    expect(third.answers.get('run')).toEqual(LOST);
    expect(opsOf(next)).toEqual(['becomeOwner', 'query']);
  }
);

// regression: a-cut-off-goodbye-failed-waiting-saves
test('the first letter of an owner that leaves amid its own work is a whole goodbye', async () => {
  const { broker, owner, next, third } = await openPages();
  third.ask('run');
  broker.handleMessage('owner', {
    type: 'db-changed',
    dbName: 'app',
    goodbye: { unsettled: [] },
  });
  expect(opsOf(next)).toEqual(['becomeOwner', 'run']);
  owner.leave([]);
  expect(opsOf(next)).toEqual(['becomeOwner', 'run']);
  expect(third.heard).toEqual(['db-changed']);
});

// regression: the-goodbye-came-after-the-news-that-the-page-was-gone
test('a goodbye that arrives after the page itself is gone still counts', async () => {
  const { owner, next, third, vanish, later } = await openPages();
  third.ask('run', 'before');
  vanish.get('owner')?.();
  third.ask('run', 'after');
  expect(opsOf(owner)).toEqual(['run']);
  expect(opsOf(next)).toEqual([]);
  owner.leave([]);
  expect(opsOf(next)).toEqual(['becomeOwner', 'run', 'run']);
  for (const run of later) run();
  expect([...third.answers.keys()]).toEqual(['connect']);
});

// regression: a-late-goodbye-failed-a-waiting-commit
test('a commit waits for the goodbye that says whether it was begun', async () => {
  const { owner, third, vanish } = await openPages();
  third.ask('txRun');
  third.ask('commitTx');
  vanish.get('owner')?.();
  expect(third.answers.get('commitTx')).toBeUndefined();
  owner.leave([]);
  expect(third.answers.get('commitTx')).toEqual(LOST_UNTOUCHED);
});

test('a page that is gone without a goodbye fails only the saves it was sent', async () => {
  const { next, third, vanish, later } = await openPages();
  third.ask('run', 'before');
  vanish.get('owner')?.();
  third.ask('run', 'after');
  expect(third.answers.get('before')).toBeUndefined();
  for (const run of later) run();
  expect(third.answers.get('before')).toEqual(LOST);
  expect(third.answers.get('after')).toBeUndefined();
  expect(opsOf(next)).toEqual(['becomeOwner', 'run']);
});

test('nobody waits for a goodbye that decides nothing', async () => {
  const { next, third, vanish } = await openPages();
  third.ask('query');
  vanish.get('owner')?.();
  expect(opsOf(next)).toEqual(['becomeOwner', 'query']);
});

test('the requests of a transaction end with the owner that ran it', async () => {
  const { owner, next, third } = await openPages();
  const ofATransaction = [
    'txRun',
    'txQuery',
    'txProgram',
    'txRunBatch',
    'commitTx',
    'rollbackTx',
  ] as const;
  for (const op of ofATransaction) third.ask(op);
  owner.leave(owner.asked.slice(0, 1).map(({ id }) => id));
  expect(opsOf(next)).toEqual(['becomeOwner']);
  const [begun, ...others] = ofATransaction;
  expect(third.answers.get(begun)).toEqual(LOST);
  expect(third.answers.get(begun)).not.toEqual(LOST_UNTOUCHED);
  for (const op of others)
    expect(third.answers.get(op)).toEqual(LOST_UNTOUCHED);
});

// regression: a-tab-kept-showing-old-data-after-two-others-closed
test('everybody looks again after a change that was begun for a page that is gone', async () => {
  const { broker, owner, next, third } = await openPages();
  third.ask('commitTx');
  const unsettled = owner.asked.map(({ id }) => id);
  broker.detachPort('third');
  owner.leave(unsettled);
  expect(next.heard).toEqual(['db-changed']);
});

test('nobody looks again when an owner leaves with nothing begun', async () => {
  const { owner, next, third } = await openPages();
  owner.leave([]);
  expect([next.heard, third.heard]).toEqual([[], []]);
});

// regression: a-late-answer-left-the-transaction-of-a-closed-tab-open
test('a late answer of a former owner hides no transaction that nobody will end', async () => {
  const { broker, owner, next, third } = await openPages();
  third.ask('beginTx');
  broker.detachPort('owner');
  broker.detachPort('third');
  owner.answer(owner.asked[0], { txId: 'ended with its owner' });
  expect(opsOf(next)).toEqual(['becomeOwner', 'beginTx']);
  next.answer(next.asked[1], { txId: 'open' });
  expect(next.asked[2]).toMatchObject({
    op: 'rollbackTx',
    payload: { txId: 'open' },
  });
});

test('only requests for the database that was left move on', async () => {
  const { owner, next, third } = await openPages(['app', 'other']);
  third.ask('run', 'here', 'app');
  third.ask('run', 'there', 'other');
  owner.leave([]);
  expect(opsOf(next)).toEqual(['becomeOwner', 'run']);
  owner.answer(owner.asked[1]);
  expect(third.answers.get('there')).toBe('done');
});

test('a request moves on as often as owners leave', async () => {
  const { owner, next, third } = await openPages();
  third.ask('run');
  owner.leave([]);
  next.leave([]);
  expect(opsOf(third)).toEqual(['becomeOwner', 'run']);
  third.answer(third.asked[1]);
  expect(third.answers.get('run')).toBe('done');
});
