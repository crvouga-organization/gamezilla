import { describe, expect, test } from 'bun:test';
import { createMutationTurnQueue } from '../src/create-mutation-client';

describe('mutation turn queue', () => {
  test('automatic work enqueued before a same-tick foreground mutation still waits for the foreground turn', async () => {
    const queue = createMutationTurnQueue();
    const order: string[] = [];
    const foregroundGate = Promise.withResolvers<void>();
    const automatic = queue.enqueue('automatic', async () => {
      order.push('automatic');
    });
    const foreground = queue.enqueue('foreground', async () => {
      order.push('foreground');
      await foregroundGate.promise;
    });
    await Promise.resolve();
    expect(order).toEqual(['foreground']);
    foregroundGate.resolve();
    await Promise.all([automatic, foreground]);
    expect(order).toEqual(['foreground', 'automatic']);
  });

  test('automatic work runs without waiting when no foreground work is pending', async () => {
    const queue = createMutationTurnQueue();
    const order: string[] = [];
    const automatic = queue.enqueue('automatic', async () => {
      order.push('automatic');
    });
    await automatic;
    expect(order).toEqual(['automatic']);
  });
});
