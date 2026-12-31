import { expect, test } from 'bun:test';
import {
  defineOutboxPassOn,
  OutboxConsumerRegistry,
} from '@platform/outbox-shared/define-consumer';
import type { ClaimRow } from '@platform/outbox-shared/delivery-claim';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { sideBySide } from '@platform/outbox-shared/run-delivery';
import { openDueWork, Ping } from './due-work-fixture';

async function startedWithin(
  started: readonly number[],
  count: number
): Promise<boolean> {
  for (let turn = 0; turn < 500 && started.length < count; turn++)
    await Promise.resolve();
  return started.length >= count;
}

// regression: telemetry-pass-ons-wait-for-one-save-each
test('unordered pass-ons for different events wait for one shared save together', async () => {
  const h = await openDueWork();
  try {
    const save = Promise.withResolvers<void>();
    const started: number[] = [];
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'telemetry:ping',
        delivery: 'background',
        unordered: true,
        on: Ping,
        passOn: async (_, payload) => {
          started.push(payload.n);
          await save.promise;
        },
      })
    );
    for (const id of ['first', 'second', 'third']) await h.append({ id });
    const drained = drainOutbox({ ...h.deps, limit: 6 });
    const together = await startedWithin(started, 3);
    save.resolve();
    expect((await drained).processed).toBe(3);
    expect(together).toBe(true);
  } finally {
    await h.db.disconnect();
  }
});

test('ordered pass-ons for different events still run one after another', async () => {
  const h = await openDueWork();
  try {
    const release = Promise.withResolvers<void>();
    const started: number[] = [];
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'ordered:ping',
        on: Ping,
        passOn: async (_, payload) => {
          started.push(payload.n);
          await release.promise;
        },
      })
    );
    for (const id of ['first', 'second']) await h.append({ id });
    const drained = drainOutbox({ ...h.deps, limit: 6 });
    const together = await startedWithin(started, 2);
    release.resolve();
    expect((await drained).processed).toBe(2);
    expect(together).toBe(false);
    expect(started).toHaveLength(2);
  } finally {
    await h.db.disconnect();
  }
});

test('unordered claims gather into one group and every claim is kept once', () => {
  const registry = new OutboxConsumerRegistry();
  const passOn = async () => undefined;
  registry.register(
    defineOutboxPassOn({ id: 'loose', unordered: true, on: Ping, passOn })
  );
  registry.register(defineOutboxPassOn({ id: 'strict', on: Ping, passOn }));
  registry.register({ id: 'writer', on: Ping, handler: passOn });
  const claim = (event_id: string, consumer_id: string): ClaimRow => ({
    id: `${event_id}:${consumer_id}`,
    event_id,
    consumer_id,
    attempts: 0,
    available_at: '2026-10-01T00:00:00.000Z',
    claimed_until: '2026-10-01T00:01:00.000Z',
  });
  const claims = [
    claim('a', 'loose'),
    claim('b', 'writer'),
    claim('c', 'loose'),
    claim('c', 'strict'),
    claim('d', 'loose'),
  ];
  const groups = sideBySide(registry, claims);
  expect(groups.map((group) => group.map((row) => row.id))).toEqual([
    ['a:loose', 'c:loose', 'd:loose'],
    ['b:writer'],
    ['c:strict'],
  ]);
  expect(new Set(groups.flat())).toEqual(new Set(claims));
});
