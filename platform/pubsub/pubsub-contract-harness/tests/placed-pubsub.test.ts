import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  createPlacedPubSub,
  type ReadPositions,
} from '@platform/pubsub-contract-harness/placed-pubsub';
import { InMemoryPubSub } from '@platform/pubsub-shared/in-memory';
import type { PubSubStatus } from '@platform/pubsub-shared/interface';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 32; turn += 1) await Promise.resolve();
}

function placed(read: ReadPositions) {
  const { clock, timers } = createHarnessClock();
  const inner = new InMemoryPubSub({ logger: createNoopLogger() });
  const pubsub = createPlacedPubSub({ inner, timers, read });
  const statuses: PubSubStatus[] = [];
  pubsub.onStatus((status) => statuses.push(status));
  const positions = () =>
    Object.fromEntries(pubsub.connection?.()?.positions ?? []);
  return { clock, inner, positions, pubsub, statuses };
}

const at =
  (standing: Readonly<Record<string, string>>): ReadPositions =>
  async (topics) =>
    Object.fromEntries(topics.map((topic) => [topic, standing[topic] ?? '0']));

test('is connected once every followed topic says where it stands', async () => {
  const { positions, pubsub, statuses } = placed(at({ a: '4', b: '9' }));
  pubsub.subscribe('a', () => {});
  pubsub.subscribe('b', () => {});
  expect(pubsub.status()).toBe('connecting');
  await settle();
  expect(pubsub.status()).toBe('connected');
  expect(positions()).toEqual({ a: '4', b: '9' });
  const connection = pubsub.connection?.();
  const leave = pubsub.subscribe('c', () => {});
  expect(pubsub.status()).toBe('connecting');
  await settle();
  expect(positions()).toEqual({ a: '4', b: '9', c: '0' });
  expect(pubsub.connection?.()).toBe(connection ?? null);
  leave();
  expect(positions()).toEqual({ a: '4', b: '9' });
  expect(statuses).toEqual(['connected', 'connecting', 'connected']);
  pubsub.close();
});

test('every return is a new connection, and looking tells where the topics stand now', async () => {
  const standing = { a: '4' };
  const { inner, positions, pubsub } = placed(at(standing));
  pubsub.subscribe('a', () => {});
  await settle();
  const first = pubsub.connection?.();
  inner.setStatusForTest('down');
  expect(pubsub.status()).toBe('down');
  expect(await pubsub.look?.('now')).toBe(false);
  standing.a = '5';
  inner.setStatusForTest('connected');
  await settle();
  expect(pubsub.connection?.()).not.toBe(first ?? null);
  expect(positions()).toEqual({ a: '5' });
  standing.a = '6';
  expect(await pubsub.look?.('patiently')).toBe(true);
  expect(positions()).toEqual({ a: '6' });
  pubsub.close();
});

test('a path that no longer answers is replaced after a while, or at once for somebody who looks', async () => {
  let isDead = false;
  const { clock, positions, pubsub, statuses } = placed(async (topics) =>
    isDead ? null : at({ a: '4' })(topics)
  );
  pubsub.subscribe('a', () => {});
  await settle();
  isDead = true;
  expect(await pubsub.look?.('patiently')).toBe(false);
  expect(pubsub.status()).toBe('down');
  clock.advance(1_000);
  await settle();
  expect(pubsub.status()).toBe('down');
  isDead = false;
  clock.advance(1_000);
  await settle();
  expect(pubsub.status()).toBe('down');
  expect(await pubsub.look?.('now')).toBe(false);
  await settle();
  expect(pubsub.status()).toBe('connected');
  expect(positions()).toEqual({ a: '4' });
  expect(statuses).toEqual([
    'connected',
    'down',
    'connecting',
    'down',
    'connecting',
    'connected',
  ]);
  pubsub.close();
});

test('a reading that fails connects without knowing where the topics stand', async () => {
  const { positions, pubsub } = placed(() =>
    Promise.reject(new Error('no database'))
  );
  pubsub.subscribe('a', () => {});
  await settle();
  expect(pubsub.status()).toBe('connected');
  expect(positions()).toEqual({});
  expect(await pubsub.look?.('now')).toBe(false);
  expect(pubsub.status()).toBe('connected');
  pubsub.close();
});
