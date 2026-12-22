import { expect, test } from 'bun:test';
import type { BrokerCore } from '@pkgs/sql-client-sqlite-web-shared-ts/broker-core';
import { createBrokerCore } from '@pkgs/sql-client-sqlite-web-shared-ts/broker-core';
import type { RpcOp } from '@pkgs/sql-client-sqlite-web-shared-ts/rpc';

type Page = {
  readonly inbox: unknown[];
  readonly send: (op: RpcOp, payload?: unknown) => void;
};

const CHANGED = { type: 'db-changed', dbName: 'app' };

async function openPage(broker: BrokerCore, id: string): Promise<Page> {
  const inbox: unknown[] = [];
  broker.attachPort({ id, postMessage: (message) => inbox.push(message) });
  const send = (op: RpcOp, payload: unknown = {}): void =>
    broker.handleMessage(id, { id: `${id}-${op}`, dbName: 'app', op, payload });
  send('connect');
  await Promise.resolve();
  await Promise.resolve();
  return { inbox, send };
}

async function openPages() {
  const broker = createBrokerCore({
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    now: () => 0,
  });
  const owner = await openPage(broker, 'owner');
  const second = await openPage(broker, 'second');
  const third = await openPage(broker, 'third');
  return { broker, owner, second, third };
}

test('a page that the broker forgot is back with its next heartbeat', async () => {
  const { broker, owner, second } = await openPages();
  broker.handleMessage('second', { type: 'force-release-all', id: 'clear' });
  broker.handleMessage('owner', { id: 'release_app', ok: true, result: null });
  expect(broker.getSlot('app')).toBeUndefined();

  second.send('heartbeat');
  owner.send('heartbeat');
  owner.send('heartbeat');
  expect(broker.getSlot('app')).toMatchObject({
    ownerPortId: 'second',
    refCount: 2,
  });
  expect(second.inbox).toContainEqual(CHANGED);
  expect(owner.inbox.filter((sent) => Bun.deepEquals(sent, CHANGED))).toEqual([
    CHANGED,
  ]);
});

test('the others look again when the owner vanished', async () => {
  const { broker, second, third } = await openPages();
  broker.detachPort('owner');
  expect(second.inbox).toContainEqual(CHANGED);
  expect(third.inbox).toContainEqual(CHANGED);
});

test('the others look again when the owner left a request unanswered', async () => {
  const { owner, second, third } = await openPages();
  second.send('run', { sql: 'SELECT 1', values: [] });
  owner.send('disconnect');
  expect(second.inbox).toContainEqual(CHANGED);
  expect(third.inbox).toContainEqual(CHANGED);
});

test('an owner that answered everything leaves without a stir', async () => {
  const { owner, second } = await openPages();
  owner.send('disconnect');
  expect(second.inbox).not.toContainEqual(CHANGED);
});
