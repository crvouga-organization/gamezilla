import { expect, test } from 'bun:test';
import {
  defineOutboxConsumer,
  defineOutboxPassOn,
} from '@pkgs/outbox-shared-ts/define-consumer';
import { OUTBOX_DELIVERY_LEASE_MS } from '@pkgs/outbox-shared-ts/delivery-claim';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { openDueWork, Ping } from './due-work-fixture';

test('a worker that resumes after takeover skips external preparation', async () => {
  const h = await openDueWork();
  try {
    let preparations = 0;
    h.registerConsumer(
      defineOutboxConsumer({
        id: 'ping-worker',
        on: Ping,
        prepare: () => Promise.resolve(++preparations),
        handler: () => Promise.resolve(),
      })
    );
    await h.append({ id: 'first' });
    const slow = await drainOutbox({
      ...h.deps,
      observePhase: async (phase, run) => {
        if (phase === 'outbox-commit') {
          h.advance(OUTBOX_DELIVERY_LEASE_MS);
          expect((await drainOutbox(h.deps)).processed).toBe(1);
        }
        return run();
      },
    });
    expect(slow.processed).toBe(0);
    expect(preparations).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});

test('a notification failure still runs committed observers once and propagates', async () => {
  const h = await openDueWork();
  try {
    let observed = 0;
    h.registerConsumer({
      id: 'ping-worker',
      on: Ping,
      handler: () =>
        new Promise((resolve) => {
          resolve({
            afterCommit: () => {
              observed++;
              return Promise.resolve();
            },
          });
        }),
    });
    await h.append({ id: 'first' });
    await expect(
      drainOutbox({
        ...h.deps,
        afterDelivery: () => Promise.reject(new Error('publish failed')),
      })
    ).rejects.toThrow('publish failed');
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    expect(observed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});

test('a pass-on that loses its claim measures room receipt once without claiming completion', async () => {
  const h = await openDueWork();
  try {
    const measured: boolean[] = [];
    let first = true;
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'ping-worker',
        on: Ping,
        passOn: async () => {
          if (!first) return;
          first = false;
          h.advance(OUTBOX_DELIVERY_LEASE_MS);
          expect((await drainOutbox(h.deps)).processed).toBe(1);
        },
      })
    );
    await h.append({ id: 'first' });
    const slow = await drainOutbox({
      ...h.deps,
      measureDelivery: () => (success) => {
        measured.push(success);
      },
    });
    expect(slow.processed).toBe(0);
    expect(measured).toEqual([true]);
  } finally {
    await h.db.disconnect();
  }
});

test('a write failure after room receipt does not finish the same measurement twice', async () => {
  const h = await openDueWork();
  try {
    const measured: boolean[] = [];
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'ping-worker',
        on: Ping,
        passOn: () => Promise.resolve(),
      })
    );
    await h.append({ id: 'first' });
    await expect(
      drainOutbox({
        ...h.deps,
        measureDelivery: () => (success) => {
          measured.push(success);
        },
        observeDelivery: () => Promise.reject(new Error('write failed')),
      })
    ).rejects.toThrow('write failed');
    expect(measured).toEqual([true]);
  } finally {
    await h.db.disconnect();
  }
});

test('a missing event counts as processed only for the worker holding its claim', async () => {
  const h = await openDueWork();
  try {
    h.registerConsumer(
      defineOutboxConsumer({
        id: 'ping-worker',
        on: Ping,
        prepare: () =>
          Promise.reject(new Error('missing events must skip preparation')),
        handler: () => Promise.resolve(),
      })
    );
    await h.append({ id: 'removed', deleted: true });
    await h.delivery({ eventId: 'removed' });
    const stale = await drainOutbox({
      ...h.deps,
      observePhase: async (phase, run) => {
        if (phase === 'outbox-commit') {
          await h.db.run(
            sql`UPDATE outbox_deliveries SET claimed_until = NULL`
          );
        }
        return run();
      },
    });
    expect(stale.processed).toBe(0);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});

test('a phase observer that fails after commit cannot drop notifications or post-commit work', async () => {
  const h = await openDueWork();
  try {
    const observed: string[] = [];
    h.registerConsumer({
      id: 'ping-worker',
      on: Ping,
      handler: () =>
        new Promise((resolve) => {
          resolve({
            notifyUserIds: ['user'],
            afterCommit: () => {
              observed.push('committed');
              return Promise.resolve();
            },
          });
        }),
    });
    await h.append({ id: 'first' });
    await expect(
      drainOutbox({
        ...h.deps,
        observePhase: async (phase, run) => {
          const result = await run();
          if (phase === 'outbox-commit') throw new Error('observation failed');
          return result;
        },
        afterDelivery: (result) =>
          new Promise<void>((resolve) => {
            observed.push(...result.notifyUserIds);

            resolve();
          }),
      })
    ).rejects.toThrow('observation failed');
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    expect(observed).toEqual(['user', 'committed']);
  } finally {
    await h.db.disconnect();
  }
});

test('a pass-on that was marked complete keeps its callback when the delivery observer fails', async () => {
  const h = await openDueWork();
  try {
    let committed = 0;
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'ping-worker',
        on: Ping,
        passOn: () =>
          new Promise((resolve) => {
            resolve({
              afterCommit: () => {
                committed++;
                return Promise.resolve();
              },
            });
          }),
      })
    );
    await h.append({ id: 'first' });
    await expect(
      drainOutbox({
        ...h.deps,
        observeDelivery: async (_, run) => {
          await run();
          throw new Error('delivery observation failed');
        },
      })
    ).rejects.toThrow('delivery observation failed');
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    expect(committed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});
