import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createConnectionGate } from '@platform/sql-client-sqlite-web-client/connection-gate';
import type { WebSqlTransport } from '@platform/sql-client-sqlite-web-client/shared-worker-transport';
import { settle } from './fake-browser';

function openGate(failures: number) {
  const { clock, timers } = createHarnessClock();
  const seen = { connects: 0, returns: 0 };
  const transport: WebSqlTransport = {
    connect: () => {
      seen.connects += 1;
      return seen.connects > 1 && seen.connects <= 1 + failures
        ? Promise.reject(new Error('no answer'))
        : Promise.resolve({ role: 'proxy' });
    },
    disconnect: () => Promise.resolve(),
    leaveOnUnload: () => undefined,
    request: () => Promise.resolve(null),
    onChanged: () => () => undefined,
    isOwner: () => false,
  };
  const gate = createConnectionGate({
    transport,
    prepared: new Map(),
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
  return { gate, seen, passSecond };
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
