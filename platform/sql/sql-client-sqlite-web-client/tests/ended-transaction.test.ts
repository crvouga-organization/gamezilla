import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger, type Logger } from '@platform/logger-shared/logger';
import { createConnectionGate } from '@platform/sql-client-sqlite-web-client/connection-gate';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { runWebSqlTransaction } from '@platform/sql-client-sqlite-web-client/web-sql-transaction';
import {
  leaderLostError,
  RPC_ERROR_TX_ABORTED,
  withErrorCode,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import sql from '@platform/sql-shared/sql';

async function reportsAfter(failure: Error): Promise<readonly string[]> {
  const reports: string[] = [];
  const logger: Logger = {
    ...createNoopLogger(),
    warn: (message) => {
      reports.push(message);
    },
  };
  const transport: WebSqlTransport = {
    pageReleased: false,
    connect: () => Promise.resolve({ role: 'proxy' }),
    handOver: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    leaveOnUnload: () => undefined,
    request: (op) =>
      op === 'beginTx'
        ? Promise.resolve({ txId: 'tx_1' })
        : Promise.reject(failure),
    onChanged: () => () => undefined,
    isOwner: () => false,
  };
  const { timers } = createHarnessClock();
  const gate = createConnectionGate({
    transport,
    logger,
    timers,
    onReturned: () => undefined,
  });
  const lost = runWebSqlTransaction({
    gate,
    transport,
    logger,
    fn: (tx) => tx.query(sql<Record<string, unknown>>`SELECT 1`),
    letGo: new AbortController().signal,
    letNextStart: () => () => true,
    awaitNextOwner: () => Promise.resolve(),
  });
  await expect(lost).rejects.toBe(failure);
  return reports;
}

// regression: ended-transaction-reported-as-failed-rollback
test.each([
  ['the tab that ran it is gone', leaderLostError()],
  [
    'the owner no longer knows it',
    withErrorCode(new Error('not active'), RPC_ERROR_TX_ABORTED),
  ],
])('a transaction leaves nothing to undo when %s', async (_why, failure) => {
  expect(await reportsAfter(failure)).toEqual([]);
});

test('a rollback that fails for another reason is reported', async () => {
  expect(await reportsAfter(new Error('disk I/O error'))).toEqual([
    'rollback after a failed transaction failed',
  ]);
});
