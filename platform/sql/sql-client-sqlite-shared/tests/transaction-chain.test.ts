import { expect, test } from 'bun:test';
import { createTransactionChain } from '../src/transaction-chain';

test('a foreground job overtakes queued background jobs without starving them', async () => {
  const enqueue = createTransactionChain();
  const order: string[] = [];
  const first = Promise.withResolvers<void>();
  const running = Promise.withResolvers<void>();
  const started = enqueue(async () => {
    order.push('bg-running');
    running.resolve();
    await first.promise;
  }, 'background');
  await running.promise;
  const queued = [
    enqueue(async () => {
      order.push('bg-1');
    }, 'background'),
    enqueue(async () => {
      order.push('bg-2');
    }, 'background'),
    enqueue(async () => {
      order.push('fg');
    }, 'foreground'),
  ];
  first.resolve();
  await Promise.all([started, ...queued]);
  expect(order).toEqual(['bg-running', 'fg', 'bg-1', 'bg-2']);
});

test('background jobs still run after a bounded number of foreground overtakes', async () => {
  const enqueue = createTransactionChain();
  const order: string[] = [];
  const first = Promise.withResolvers<void>();
  const running = Promise.withResolvers<void>();
  const started = enqueue(async () => {
    running.resolve();
    await first.promise;
  }, 'background');
  await running.promise;
  const jobs = [
    enqueue(async () => {
      order.push('bg');
    }, 'background'),
  ];
  for (let i = 0; i < 6; i += 1) {
    jobs.push(
      enqueue(async () => {
        order.push(`fg-${i}`);
      }, 'foreground')
    );
  }
  first.resolve();
  await Promise.all([started, ...jobs]);
  expect(order[0]).toBe('fg-0');
  expect(order).toContain('bg');
  expect(order.indexOf('bg')).toBeLessThan(order.indexOf('fg-5'));
});
