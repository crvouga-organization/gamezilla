import { expect, test } from 'bun:test';
import type { Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createOwnerRuntime } from '@platform/sql-client-sqlite-web-client/owner-runtime';
import { createMemorySqlOwner } from '@platform/sql-client-sqlite-web-shared/memory-sql-owner';
import type {
  RpcOp,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { RPC_ERROR_TX_PREEMPTED } from '@platform/sql-client-sqlite-web-shared/rpc';

const parkedTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  setInterval: () => 0,
  clearInterval: () => undefined,
};

function txIdOf(begun: RpcResponse): string {
  if (!begun.ok) throw new Error(begun.error.message);
  if (
    typeof begun.result !== 'object' ||
    begun.result === null ||
    !('txId' in begun.result) ||
    typeof begun.result.txId !== 'string'
  )
    throw new Error('beginTx returned no transaction id');
  return begun.result.txId;
}

test('a late statement for a preempted transaction still reports that preemption after a later abort', async () => {
  const logger = createNoopLogger();
  const runtime = createOwnerRuntime({
    dbName: 'queue',
    timers: parkedTimers,
    logger,
    createOwner: () => createMemorySqlOwner({ dbName: 'queue', logger }),
  });
  await runtime.open();
  const ask = (op: RpcOp, payload: RpcRequest['payload']) =>
    runtime.handleRequest({
      id: `rpc_${op}`,
      dbName: 'queue',
      op,
      payload,
    });
  try {
    await ask('run', {
      sql: 'CREATE TABLE moves (id TEXT)',
      values: [],
    });
    const first = await ask('beginTx', {});
    const tx1 = txIdOf(first);
    await ask('txRun', {
      txId: tx1,
      sql: { sql: "INSERT INTO moves VALUES ('held')", values: [] },
    });
    const foreground = await ask('beginTx', { priority: 'foreground' });
    const fgId = txIdOf(foreground);
    await ask('txRun', {
      txId: fgId,
      sql: { sql: "INSERT INTO moves VALUES ('fg')", values: [] },
    });
    await ask('commitTx', { txId: fgId });
    const second = await ask('beginTx', {});
    const tx2 = txIdOf(second);
    const laterForeground = await ask('beginTx', { priority: 'foreground' });
    const laterFgId = txIdOf(laterForeground);
    await ask('commitTx', { txId: laterFgId });
    await ask('rollbackTx', { txId: tx2 }).catch(() => undefined);
    const late = await ask('txRun', {
      txId: tx1,
      sql: { sql: 'SELECT 1', values: [] },
    });
    expect(late.ok).toBe(false);
    if (late.ok) return;
    expect(late.error.code).toBe(RPC_ERROR_TX_PREEMPTED);
    expect(late.error.message).not.toContain('is not active');
  } finally {
    await runtime.close();
  }
});
