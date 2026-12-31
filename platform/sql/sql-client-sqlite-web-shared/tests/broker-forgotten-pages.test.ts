import { expect, test } from 'bun:test';
import type { BrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import { createBrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import type { RpcOp } from '@platform/sql-client-sqlite-web-shared/rpc';

type Page = {
  readonly inbox: unknown[];
  readonly send: (op: RpcOp, payload?: unknown) => void;
};

const CHANGED = { type: 'db-changed', dbName: 'app' };

async function openPage(
  broker: BrokerCore,
  id: string,
  beforeItsFirstLetter = (): void => undefined
): Promise<Page> {
  const inbox: unknown[] = [];
  broker.attachPort({ id, postMessage: (message) => inbox.push(message) });
  beforeItsFirstLetter();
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

// regression: a-closed-tab-was-chosen-to-run-the-database
test('a page that closed before its first letter was read never runs the database', async () => {
  const { broker, second, third } = await openPages();
  const late = await openPage(broker, 'late', () => broker.detachPort('late'));
  expect(broker.getSlot('app')?.portIds).not.toContain('late');
  expect(broker.getPortLastSeen('late')).toBeUndefined();

  for (const gone of ['owner', 'second']) broker.detachPort(gone);
  expect(broker.getSlot('app')).toMatchObject({
    ownerPortId: 'third',
    refCount: 1,
  });
  const chosen = expect.objectContaining({ op: 'becomeOwner' });
  expect(second.inbox).toContainEqual(chosen);
  expect(third.inbox).toContainEqual(chosen);
  expect(late.inbox).toEqual([]);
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

async function clearWithWaitingTimers() {
  const waits: (() => void)[] = [];
  const broker = createBrokerCore({
    setTimeout: (run) => waits.push(run),
    clearTimeout: () => undefined,
    now: () => 0,
  });
  const owner = await openPage(broker, 'owner');
  const other = await openPage(broker, 'other');
  broker.handleMessage('other', { type: 'force-release-all', id: 'clear' });
  return { broker, owner, other, waits };
}

test('clearing goes on as soon as the owner it waits for has left', async () => {
  const { broker, owner, other } = await clearWithWaitingTimers();
  expect(other.inbox).not.toContainEqual({
    id: 'clear',
    ok: true,
    result: null,
  });
  owner.send('disconnect');
  expect(other.inbox).toContainEqual({ id: 'clear', ok: true, result: null });
  expect(other.inbox).not.toContainEqual(
    expect.objectContaining({ op: 'becomeOwner' })
  );
  expect(broker.getSlot('app')).toBeUndefined();
});

test('a page that took over while another cleared stays the owner', async () => {
  const { broker, owner, waits } = await clearWithWaitingTimers();
  owner.send('disconnect');
  await openPage(broker, 'reloaded');
  for (const run of waits) run();
  expect(broker.getSlot('app')).toMatchObject({ ownerPortId: 'reloaded' });

  broker.handleMessage('other', {
    id: 'other-heartbeat',
    dbName: 'app',
    op: 'heartbeat',
    payload: {},
  });
  expect(broker.getSlot('app')).toMatchObject({
    ownerPortId: 'reloaded',
    refCount: 2,
  });
});

test('clearing forgets only the owners it asked', async () => {
  const { broker, owner, waits } = await clearWithWaitingTimers();
  const late = await openPage(broker, 'late');
  broker.handleMessage('late', {
    id: 'late-connect',
    dbName: 'second',
    op: 'connect',
    payload: {},
  });
  await Promise.resolve();
  await Promise.resolve();
  for (const run of waits) run();
  expect(broker.getSlot('app')).toBeUndefined();
  expect(broker.getSlot('second')).toMatchObject({ ownerPortId: 'late' });
  expect(late.inbox).toContainEqual({
    id: 'late-connect',
    ok: true,
    result: { role: 'owner' },
  });
  expect(owner.inbox).toContainEqual(
    expect.objectContaining({ op: 'releaseOwner' })
  );
});
