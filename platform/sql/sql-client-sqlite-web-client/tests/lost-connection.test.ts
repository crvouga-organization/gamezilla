import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createConnectionGate } from '@platform/sql-client-sqlite-web-client/connection-gate';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { runWebSqlTransaction } from '@platform/sql-client-sqlite-web-client/web-sql-transaction';
import { settle } from './fake-browser';

function openGate(failures: number) {
  const { clock, timers } = createHarnessClock();
  const seen = { connects: 0, returns: 0 };
  const requests: string[] = [];
  let released = false;
  const transport: WebSqlTransport = {
    get pageReleased() {
      return released;
    },
    connect: () => {
      seen.connects += 1;
      return seen.connects > 1 && seen.connects <= 1 + failures
        ? Promise.reject(new Error('no answer'))
        : Promise.resolve({ role: 'proxy' });
    },
    handOver: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    leaveOnUnload: () => {
      released = true;
    },
    request: async (op) => {
      requests.push(op);
      if (released) throw new Error('SQLite page released');
      return op === 'beginTx' ? { txId: 'tx' } : null;
    },
    onChanged: () => () => undefined,
    isOwner: () => false,
  };
  const gate = createConnectionGate({
    transport,
    logger: createNoopLogger(),
    timers,
    onReturned: () => {
      seen.returns += 1;
    },
  });
  const passSecond = async (): Promise<void> => {
    clock.advance(1_000);
    await settle();
  };
  return { gate, seen, passSecond, transport, requests };
}

test('an open page that lost its connection tries again every second and then reads again', async () => {
  const { gate, seen, passSecond } = openGate(2);
  await gate.ensureConnected();
  gate.loseConnection(new Error('the shared worker ended'));
  await settle();
  expect(seen).toEqual({ connects: 1, returns: 0 });
  await passSecond();
  await passSecond();
  expect(seen).toEqual({ connects: 3, returns: 0 });
  await passSecond();
  expect(seen).toEqual({ connects: 4, returns: 1 });
  await passSecond();
  expect(seen).toEqual({ connects: 4, returns: 1 });
});

test('a page that disconnected does not come back', async () => {
  const { gate, seen, passSecond } = openGate(0);
  await gate.ensureConnected();
  gate.loseConnection(new Error('the shared worker ended'));
  await gate.disconnect();
  await passSecond();
  expect(seen).toEqual({ connects: 1, returns: 0 });
});

test.each([false, true])(
  'a failed transaction rolls back while its page can still send requests, released=%p',
  async (released) => {
    const { gate, transport, requests } = openGate(0);
    const failure = new Error('write failed');
    const write = runWebSqlTransaction({
      gate,
      transport,
      logger: createNoopLogger(),
      letGo: new AbortController().signal,
      letNextStart: () => () => true,
      awaitNextOwner: () => Promise.resolve(),
      fn: async () => {
        if (released) transport.leaveOnUnload();
        throw failure;
      },
    });
    await expect(write).rejects.toBe(failure);
    expect(requests).toEqual(
      released ? ['beginTx'] : ['beginTx', 'rollbackTx']
    );
  }
);
