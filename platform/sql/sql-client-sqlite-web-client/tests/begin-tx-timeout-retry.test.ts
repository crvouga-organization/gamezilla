import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createConnectionGate } from '@platform/sql-client-sqlite-web-client/connection-gate';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { runWebSqlTransaction } from '@platform/sql-client-sqlite-web-client/web-sql-transaction';
import {
  RPC_ERROR_TIMEOUT,
  withErrorCode,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';

function timeoutError(): Error {
  return withErrorCode(
    new Error('RPC timed out for op "beginTx"'),
    RPC_ERROR_TIMEOUT
  );
}

async function runWithBeginOutcomes(
  outcomes: readonly ('timeout' | 'ok')[]
): Promise<{ result: unknown; beginCalls: number }> {
  let beginCalls = 0;
  const transport: WebSqlTransport = {
    pageReleased: false,
    connect: () => Promise.resolve({ role: 'proxy' }),
    handOver: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    leaveOnUnload: () => undefined,
    request: (op) => {
      if (op === 'beginTx') {
        beginCalls += 1;
        return outcomes[beginCalls - 1] === 'ok'
          ? Promise.resolve({ txId: 'tx_1' })
          : Promise.reject(timeoutError());
      }
      if (op === 'txQuery') return Promise.resolve([]);
      if (op === 'commitTx') return Promise.resolve(null);
      return Promise.reject(new Error(`unexpected op ${op}`));
    },
    onChanged: () => () => undefined,
    isOwner: () => false,
  };
  const { timers } = createHarnessClock();
  const gate = createConnectionGate({
    transport,
    logger: createNoopLogger(),
    timers,
    onReturned: () => undefined,
  });
  const result = await runWebSqlTransaction({
    gate,
    transport,
    logger: createNoopLogger(),
    fn: (tx) => tx.query(sql<Record<string, unknown>>`SELECT 1`),
    letGo: new AbortController().signal,
    letNextStart: () => () => true,
    awaitNextOwner: () => Promise.resolve(),
  });
  return { result, beginCalls };
}

// regression: beginTx timeout retry only fired once, so a slow worker
// that missed two windows failed the whole boot.
test('beginTx is retried after repeated timeouts until the worker answers', async () => {
  const { result, beginCalls } = await runWithBeginOutcomes([
    'timeout',
    'timeout',
    'ok',
  ]);
  expect(beginCalls).toBe(3);
  expect(result).toEqual([]);
});

test('beginTx retries are bounded when the worker never answers', async () => {
  await expect(
    runWithBeginOutcomes(['timeout', 'timeout', 'timeout'])
  ).rejects.toThrow('RPC timed out');
});
