import { expect, test } from 'bun:test';
import { OUTBOX_DELIVERY_LEASE_MS } from '@pkgs/outbox-shared-ts/delivery-claim';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { openDueWork } from './due-work-fixture';

// regression: outbox-overlapping-drains-claim-same-deliveries
test('a drain starting mid-delivery leaves the running drain its claimed deliveries', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'first', at: -2 });
    await h.append({ id: 'second', at: -1 });
    let overlapping: Awaited<ReturnType<typeof drainOutbox>> | undefined;
    const running = await drainOutbox({
      ...h.deps,
      observePhase: async (phase, run) => {
        if (phase === 'outbox-commit' && overlapping === undefined)
          overlapping = await drainOutbox(h.deps);
        return run();
      },
    });
    expect(overlapping?.processed).toBe(0);
    expect(running.processed).toBe(2);
    expect(h.attempts).toEqual(['first:ping-worker', 'second:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('deliveries a crashed drain claimed wait out its lease, then run once', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'first' });
    let crashed = (): void => undefined;
    const reachedDelivery = new Promise<void>((resolve) => {
      crashed = resolve;
    });
    void drainOutbox({
      ...h.deps,
      observePhase: async (phase, run) => {
        if (phase !== 'outbox-commit') {
          return run();
        }
        crashed();
        return new Promise<never>(() => undefined);
      },
    });
    await reachedDelivery;
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    h.advance(OUTBOX_DELIVERY_LEASE_MS - 1);
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    h.advance(1);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    expect(h.seen).toEqual(['ping-worker:7']);
  } finally {
    await h.db.disconnect();
  }
});

test('a drain that fails hands back the deliveries it had not reached', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'first', at: -1 });
    await h.append({ id: 'second' });
    await expect(
      drainOutbox({
        ...h.deps,
        afterDelivery: () => Promise.reject(new Error('publish failed')),
      })
    ).rejects.toThrow('publish failed');
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    expect(h.attempts).toEqual(['first:ping-worker', 'second:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('a drain whose lease expired mid-round never delivers what another drain reclaimed', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'first', at: -1 });
    await h.append({ id: 'second' });
    let reclaimed: Awaited<ReturnType<typeof drainOutbox>> | undefined;
    const slow = await drainOutbox({
      ...h.deps,
      observePhase: async (phase, run) => {
        if (phase === 'outbox-commit' && reclaimed === undefined) {
          h.advance(OUTBOX_DELIVERY_LEASE_MS);
          reclaimed = await drainOutbox(h.deps);
        }
        return run();
      },
    });
    expect(reclaimed?.processed).toBe(2);
    expect(slow.processed).toBe(0);
    expect(h.seen).toEqual(['ping-worker:7', 'ping-worker:7']);
    expect(h.attempts).toEqual(['first:ping-worker', 'second:ping-worker']);
  } finally {
    await h.db.disconnect();
  }
});

test('a failed scoped drain releases claims from both sides of materialization', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'existing', at: -1 });
    await h.delivery({ eventId: 'existing', at: -1 });
    await h.append({ id: 'missing' });
    let leases = 0;
    await expect(
      drainOutbox({
        ...h.deps,
        eventIds: ['existing', 'missing'],
        observePhase: async (phase, run) => {
          if (phase === 'outbox-claim') {
            leases++;
            h.advance(1);
          }
          if (phase === 'outbox-commit') throw new Error('drain interrupted');
          return run();
        },
      })
    ).rejects.toThrow('drain interrupted');
    expect(leases).toBe(2);
    expect((await drainOutbox(h.deps)).processed).toBe(2);
  } finally {
    await h.db.disconnect();
  }
});

test('a failed claim observer leaves all deliveries available to the next drain', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'observed' });
    await expect(
      drainOutbox({
        ...h.deps,
        observeClaimed: () => {
          throw new Error('observer failed');
        },
      })
    ).rejects.toThrow('observer failed');
    expect((await drainOutbox(h.deps)).processed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});

test('a failing yield check returns unstarted deliveries to the queue', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'first' });
    await h.append({ id: 'second' });
    await expect(
      drainOutbox({
        ...h.deps,
        shouldYield: () => {
          if (h.seen.length > 0) throw new Error('budget check failed');
          return false;
        },
      })
    ).rejects.toThrow('budget check failed');
    expect((await drainOutbox(h.deps)).processed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});

test('an observer that fails after the lease query returns does not strand a claim', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    await h.append({ id: 'existing' });
    await h.delivery({ eventId: 'existing' });
    await expect(
      drainOutbox({
        ...h.deps,
        observePhase: async (phase, run) => {
          const result = await run();
          if (phase === 'outbox-claim')
            throw new Error('lease observation failed');
          return result;
        },
      })
    ).rejects.toThrow('lease observation failed');
    expect((await drainOutbox(h.deps)).processed).toBe(1);
  } finally {
    await h.db.disconnect();
  }
});
