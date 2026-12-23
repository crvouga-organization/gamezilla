import { expect, test } from 'bun:test';
import { defineOutboxPassOn } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { withRememberedOutboxEvents } from '@pkgs/outbox-shared-ts/remembered-events';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { openDueWork, Ping } from './due-work-fixture';
import { interceptClient } from './intercept-client';

async function withPassOn(
  run: (
    h: Awaited<ReturnType<typeof openDueWork>>,
    seen: number[]
  ) => Promise<void>,
  failOnce = false
) {
  const h = await openDueWork();
  try {
    const seen: number[] = [];
    h.registerConsumer(
      defineOutboxPassOn({
        id: 'ping-worker',
        on: Ping,
        passOn: (_, payload): Promise<void> => {
          seen.push(payload.n);
          return failOnce && seen.length === 1
            ? Promise.reject(new Error('try later'))
            : Promise.resolve();
        },
      })
    );
    await withRememberedOutboxEvents(() => run(h, seen));
  } finally {
    await h.db.disconnect();
  }
}

test('a rolled-back send never starts a request pass-on', async () => {
  await withPassOn(async (h, seen) => {
    await expect(
      h.db.transaction(async (tx) => {
        await h.append({ id: 'gone' }, tx);
        throw new Error('rollback');
      })
    ).rejects.toThrow('rollback');
    expect(
      (await drainOutbox({ ...h.deps, eventIds: ['gone'] })).processed
    ).toBe(0);
    expect(seen).toEqual([]);
  });
});

test('sending a processed event again does not repeat its pass-on in a new request', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'once' });
    expect(
      (await drainOutbox({ ...h.deps, eventIds: ['once'] })).processed
    ).toBe(1);
    await withRememberedOutboxEvents(async () => {
      await h.append({ id: 'once' });
      expect(
        (await drainOutbox({ ...h.deps, eventIds: ['once'] })).processed
      ).toBe(0);
    });
    expect(seen).toEqual([7]);
  });
});

test('a later attempt in the same request retries a failed pass-on', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'retry' });
    expect(
      (await drainOutbox({ ...h.deps, eventIds: ['retry'] })).processed
    ).toBe(0);
    h.advance(1000);
    expect(
      (await drainOutbox({ ...h.deps, eventIds: ['retry'] })).processed
    ).toBe(1);
    expect(seen).toEqual([7, 7]);
  }, true);
});

test('a causation-scoped drain leaves unrelated pass-ons untouched', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'other', causation: 'other-action' });
    await drainOutbox({ ...h.deps, causationIds: ['this-action'] });
    expect(seen).toEqual([]);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    expect(seen).toEqual([7]);
  });
});

test('an earlier request that resumes after another worker finished skips the completed pass-on', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'claimed-elsewhere' });
    await withRememberedOutboxEvents(async () => {
      expect(
        (await drainOutbox({ ...h.deps, eventIds: ['claimed-elsewhere'] }))
          .processed
      ).toBe(1);
    });
    expect(
      (await drainOutbox({ ...h.deps, eventIds: ['claimed-elsewhere'] }))
        .processed
    ).toBe(0);
    expect(seen).toEqual([7]);
  });
});

test.each([0, -1])(
  'a delivery limit of %i materializes work without sending to the room',
  async (limit) => {
    await withPassOn(async (h, seen) => {
      await h.append({ id: 'defer' });
      expect((await drainOutbox({ ...h.deps, limit })).processed).toBe(0);
      expect(await h.deliveryState()).toHaveLength(1);
      expect(seen).toEqual([]);
      expect((await drainOutbox(h.deps)).processed).toBe(1);
      expect(seen).toEqual([7]);
    });
  }
);

test('a drain that yields before claiming leaves external calls to the next worker', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'yield' });
    await drainOutbox({ ...h.deps, shouldYield: () => true });
    expect(seen).toEqual([]);
    await withRememberedOutboxEvents(async () => {
      expect((await drainOutbox(h.deps)).processed).toBe(1);
    });
    expect(seen).toEqual([7]);
  });
});

test('a bounded drain starts only the pass-ons that fit in the batch', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'one' });
    await h.append({ id: 'two' });
    expect((await drainOutbox({ ...h.deps, limit: 1 })).processed).toBe(1);
    expect(seen).toEqual([7]);
    await withRememberedOutboxEvents(async () => {
      expect((await drainOutbox(h.deps)).processed).toBe(1);
    });
    expect(seen).toEqual([7, 7]);
  });
});

test('an invalid stored payload is set aside even on the early pass-on path', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'invalid' });
    await h.db.run(
      sql`UPDATE outbox_events SET payload = ${'{}'} WHERE id = ${'invalid'}`
    );
    const result = await drainOutbox({ ...h.deps, eventIds: ['invalid'] });
    expect(result.exhausted).toBe(1);
    expect(seen).toEqual([]);
  });
});

test('a failed early lookup falls back to the leased payload without spending a delivery attempt', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'lookup' });
    let failed = false;
    const db = interceptClient(h.db, () => (statement) => {
      if (!failed && statement.includes('LEFT JOIN outbox_deliveries')) {
        failed = true;
        throw new Error('early read failed');
      }
    });
    const result = await drainOutbox({ ...h.deps, db, eventIds: ['lookup'] });
    expect(failed).toBe(true);
    expect(result.processed).toBe(1);
    expect(seen).toEqual([7]);
    expect((await h.deliveryState())[0]?.attempts).toBe(0);
  });
});
