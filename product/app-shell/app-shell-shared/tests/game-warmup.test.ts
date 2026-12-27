import { afterEach, expect, test } from 'bun:test';
import {
  loadAfterWarmup,
  warmGamesWith,
} from '@product/app-shell-shared/game-warmup';

afterEach(() => {
  warmGamesWith(() => Promise.resolve());
});

test('every game is evaluated in its own turn before the registry of all games loads', async () => {
  const order: string[] = [];
  warmGamesWith(async () => {
    for (const game of ['first', 'second']) {
      await Promise.resolve();
      order.push(game);
    }
  });
  const loaded = await loadAfterWarmup(async () => {
    order.push('registry');
    return order.length;
  });
  expect(loaded).toBe(3);
  expect(order).toEqual(['first', 'second', 'registry']);
});

test('a warmup that fails leaves the registry to load the games itself', async () => {
  warmGamesWith(() => Promise.reject(new Error('offline')));
  expect(await loadAfterWarmup(() => Promise.resolve('games'))).toBe('games');
});
