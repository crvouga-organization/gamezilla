import { expect, test } from 'bun:test';
import type { BrokerPort } from '@platform/sql-client-sqlite-web-shared/broker-core';
import { createBrokerCore } from '@platform/sql-client-sqlite-web-shared/broker-core';
import type {
  BrokerToTabMessage,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';

function mockPort(id: string, inbox: BrokerToTabMessage[]): BrokerPort {
  return {
    id,
    postMessage: (message) => {
      inbox.push(message);
    },
  };
}

function responseTo(
  inbox: readonly BrokerToTabMessage[],
  id: string
): RpcResponse {
  for (const message of inbox) {
    if ('ok' in message && message.id === id) return message;
  }
  throw new Error(`no response with id ${id} in inbox`);
}

function requestTo(
  inbox: readonly BrokerToTabMessage[],
  op: string
): RpcRequest {
  for (const message of inbox) {
    if ('op' in message && message.op === op) return message;
  }
  throw new Error(`no ${op} request in inbox`);
}

async function openOwnerAndProxy() {
  const broker = createBrokerCore({
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    now: () => 0,
  });
  const ownerInbox: BrokerToTabMessage[] = [];
  const proxyInbox: BrokerToTabMessage[] = [];
  broker.attachPort(mockPort('owner', ownerInbox));
  broker.attachPort(mockPort('proxy', proxyInbox));
  broker.handleMessage('owner', {
    id: 'c1',
    dbName: 'db1',
    op: 'connect',
    payload: {},
  });
  broker.handleMessage('proxy', {
    id: 'c2',
    dbName: 'db1',
    op: 'connect',
    payload: {},
  });
  await Promise.resolve();
  await Promise.resolve();
  ownerInbox.length = 0;
  proxyInbox.length = 0;
  return { broker, ownerInbox, proxyInbox };
}

test('broker rolls back a late beginTx response whose caller already disconnected', async () => {
  const { broker, ownerInbox, proxyInbox } = await openOwnerAndProxy();
  broker.handleMessage('proxy', {
    id: 'tx_req',
    dbName: 'db1',
    op: 'beginTx',
    payload: {},
  });
  const forwarded = requestTo(ownerInbox, 'beginTx');
  ownerInbox.length = 0;

  broker.handleMessage('proxy', {
    id: 'd1',
    dbName: 'db1',
    op: 'disconnect',
    payload: {},
  });
  proxyInbox.length = 0;

  broker.handleMessage('owner', {
    id: forwarded.id,
    ok: true,
    result: { txId: 'tx_orphaned' },
  });

  expect(proxyInbox).toHaveLength(0);
  expect(requestTo(ownerInbox, 'rollbackTx')).toMatchObject({
    dbName: 'db1',
    op: 'rollbackTx',
    payload: { txId: 'tx_orphaned' },
  });
});

test('broker rolls back an active transaction when its proxy detaches mid-transaction', async () => {
  const { broker, ownerInbox, proxyInbox } = await openOwnerAndProxy();
  broker.handleMessage('proxy', {
    id: 'tx_req',
    dbName: 'db1',
    op: 'beginTx',
    payload: {},
  });
  const forwarded = requestTo(ownerInbox, 'beginTx');
  ownerInbox.length = 0;

  broker.handleMessage('owner', {
    id: forwarded.id,
    ok: true,
    result: { txId: 'tx_active' },
  });
  expect(responseTo(proxyInbox, 'tx_req')).toMatchObject({
    ok: true,
    result: { txId: 'tx_active' },
  });

  broker.detachPort('proxy');
  expect(requestTo(ownerInbox, 'rollbackTx')).toMatchObject({
    dbName: 'db1',
    op: 'rollbackTx',
    payload: { txId: 'tx_active' },
  });
});
