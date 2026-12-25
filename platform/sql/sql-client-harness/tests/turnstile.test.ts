import { expect, test } from 'bun:test';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Turnstile } from '../src/turnstile';
import { createTurnstile } from '../src/turnstile';

const FLOWS = ['ann', 'ben', 'cid'];

async function rest(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await waitQuiescence();
}

async function round(turnstile: Turnstile, passed: string[]): Promise<void> {
  const walk = async (flow: string): Promise<void> => {
    turnstile.expect(flow);
    await turnstile.start(flow);
    for (let stop = 0; stop < 3; stop += 1) {
      passed.push(flow);
      await turnstile.pause();
    }
    turnstile.leave(flow);
  };
  await Promise.all(FLOWS.map(walk));
}

async function orderOf(seed: number, betweenRounds: number): Promise<string> {
  const turnstile = createTurnstile(createRng(seed));
  const passed: string[] = [];
  for (let one = 0; one < 3; one += 1) {
    await round(turnstile, passed);
    await rest(betweenRounds);
  }
  return passed.join(' ');
}

test('who passes next depends on the seed, never on how long the real work between two rounds takes', async () => {
  for (let seed = 0; seed < 20; seed += 1) {
    const order = await orderOf(seed, 0);
    expect(await orderOf(seed, 1)).toBe(order);
    expect(await orderOf(seed, 5)).toBe(order);
  }
});

test('other seeds give other orders', async () => {
  const orders = new Set<string>();
  for (let seed = 0; seed < 20; seed += 1) orders.add(await orderOf(seed, 0));
  expect(orders.size).toBeGreaterThan(15);
});
