import { expect, test } from 'bun:test';
import { defineOutboxPassOn } from '@pkgs/outbox-shared-ts/define-consumer';
import { drainOutbox } from '@pkgs/outbox-shared-ts/drain';
import { withRememberedOutboxEvents } from '@pkgs/outbox-shared-ts/remembered-events';
import { openDueWork, Ping } from './due-work-fixture';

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
        passOn: async (_, payload) => {
          seen.push(payload.n);
          if (failOnce && seen.length === 1) throw new Error('try later');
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
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    expect(seen).toEqual([]);
  });
});

test('sending a processed event again does not repeat its pass-on in a new request', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'once' });
    expect((await drainOutbox(h.deps)).processed).toBe(1);
    await withRememberedOutboxEvents(async () => {
      await h.append({ id: 'once' });
      expect((await drainOutbox(h.deps)).processed).toBe(0);
    });
    expect(seen).toEqual([7]);
  });
});

test('a later attempt in the same request retries a failed pass-on', async () => {
  await withPassOn(async (h, seen) => {
    await h.append({ id: 'retry' });
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    h.advance(1000);
    expect((await drainOutbox(h.deps)).processed).toBe(1);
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
      expect((await drainOutbox(h.deps)).processed).toBe(1);
    });
    expect((await drainOutbox(h.deps)).processed).toBe(0);
    expect(seen).toEqual([7]);
  });
});
