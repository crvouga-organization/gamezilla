import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { MAX_KNOWN_BUCKETS_PER_MONTH } from '@platform/sync-engine-server/known-mutation-buckets';
import {
  CHANGES_KNOWN_PER_MONTH,
  forgetSettledReceipts,
  isSettledMutation,
  mayOutliveItsReceipt,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { DAY_MS, openServerThatForgets } from './known-mutations-fixture';

const START = '2026-12-28T19:00:00.000Z';
const KEY_LENGTH = 12;

const keyOf = (id: string): string => sha256Hex(id).slice(0, KEY_LENGTH);

test.each([1, 6, 8, 100, 365, 395])(
  'a change sent again %i days later is saved only once',
  async (days) => {
    const server = await openServerThatForgets(START);
    try {
      const change = server.change('first');
      expect(await server.send(change)).toBe('applied');
      server.wait(days * DAY_MS);
      await server.forget();
      expect(await server.send(change)).toBe('applied');
      expect(await server.send(change)).toBe('applied');
      expect(server.effects()).toEqual(['first']);
      expect(await server.receipts()).toEqual(days < 7 ? ['first'] : []);
      expect(await server.send(server.change('second'))).toBe('applied');
      expect(server.effects()).toEqual(['first', 'second']);
    } finally {
      await server.db.disconnect();
    }
  }
);

test('a receipt shrinks to a mark after seven days and not before', async () => {
  const server = await openServerThatForgets(START);
  try {
    await server.send(server.change('first'));
    server.wait(RECEIPT_KEPT_MS - 1);
    await server.forget();
    expect(await server.receipts()).toEqual(['first']);
    expect(await server.months()).toEqual([]);
    server.wait(1);
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(await server.months()).toEqual([
      { id: '2026-12:acct:alice', keys: keyOf('first') },
      { id: '2026-12:phone', keys: keyOf('first') },
    ]);
  } finally {
    await server.db.disconnect();
  }
});

test('changes are marked in the month they were saved, one row per device', async () => {
  const server = await openServerThatForgets('2026-12-31T23:59:59.999Z');
  try {
    const changes = [server.change('a'), server.change('b', 'tablet')];
    for (const change of changes) await server.send(change);
    server.at('2027-01-01T00:00:00.000Z');
    changes.push(server.change('c'), server.change('d'));
    for (const change of changes.slice(2)) await server.send(change);
    server.wait(8 * DAY_MS);
    await server.forget(1);
    expect(await server.months()).toEqual([
      { id: '2026-12:acct:alice', keys: `${keyOf('a')}${keyOf('b')}` },
      { id: '2026-12:phone', keys: keyOf('a') },
      { id: '2026-12:tablet', keys: keyOf('b') },
      { id: '2027-01:acct:alice', keys: `${keyOf('c')}${keyOf('d')}` },
      { id: '2027-01:phone', keys: `${keyOf('c')}${keyOf('d')}` },
    ]);
    for (const change of changes)
      expect(await server.send(change)).toBe('applied');
    expect(server.effects()).toEqual(['a', 'b', 'c', 'd']);
  } finally {
    await server.db.disconnect();
  }
});

test('a change is known until the end of the thirteenth month after it', async () => {
  const server = await openServerThatForgets(START);
  try {
    const change = server.change('first');
    await server.send(change);
    server.at('2028-01-31T23:59:59.999Z');
    await server.forget();
    await server.send(change);
    expect(server.effects()).toEqual(['first']);
    server.at('2028-02-01T00:00:00.000Z');
    await server.forget();
    expect(await server.months()).toEqual([]);
    await server.send(change);
    expect(server.effects()).toEqual(['first', 'first']);
  } finally {
    await server.db.disconnect();
  }
});

test('a refused change is judged anew once its receipt is gone', async () => {
  const server = await openServerThatForgets(START);
  try {
    const change = server.change('first');
    server.allow(false);
    expect(await server.send(change)).toBe('rejected');
    server.allow(true);
    server.wait(6 * DAY_MS);
    await server.forget();
    expect(await server.send(change)).toBe('rejected');
    expect(await server.refusals()).toEqual(['first']);
    server.wait(DAY_MS);
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(await server.refusals()).toEqual([]);
    expect(await server.months()).toEqual([]);
    expect(await server.send(change)).toBe('applied');
    expect(server.effects()).toEqual(['first']);
  } finally {
    await server.db.disconnect();
  }
});

test('a refused change keeps no saved change from being marked', async () => {
  const server = await openServerThatForgets(START);
  try {
    await server.send(server.change('saved'));
    server.allow(false);
    await server.send(server.change('refused'));
    server.wait(8 * DAY_MS);
    await server.forget();
    expect(await server.months()).toEqual([
      { id: '2026-12:acct:alice', keys: keyOf('saved') },
      { id: '2026-12:phone', keys: keyOf('saved') },
    ]);
  } finally {
    await server.db.disconnect();
  }
});

test('a change is recognised by its whole mark and on its own device only', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const half = keyOf('first').slice(KEY_LENGTH / 2);
    const shifted = `${half}${keyOf('first')}${half}`;
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone'}, ${shifted}, ${now}, ${now}, ${null}),
             (${'2026-12:tablet'}, ${keyOf('first')}, ${now}, ${now}, ${null})
    `);
    const known = (clientId: string) =>
      isSettledMutation(server.db, { id: 'first', clientId }, server.now());
    expect(await known('phone')).toBe(false);
    expect(await known('tablet')).toBe(true);
    expect(await known('laptop')).toBe(false);
  } finally {
    await server.db.disconnect();
  }
});

test('a device that saves without end spills into overflow buckets without dropping keys', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const nearlyFull = keyOf('other').repeat(CHANGES_KNOWN_PER_MONTH - 1);
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone'}, ${nearlyFull}, ${now}, ${now}, ${null})
    `);
    for (const id of ['a', 'b']) await server.send(server.change(id));
    server.wait(8 * DAY_MS);
    await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 1 });
    await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 1 });
    expect(await server.receipts()).toEqual([]);
    expect(await server.months()).toEqual([
      { id: '2026-12:acct:alice', keys: `${keyOf('a')}${keyOf('b')}` },
      { id: '2026-12:phone', keys: `${nearlyFull}${keyOf('a')}` },
      { id: '2026-12:phone#1', keys: keyOf('b') },
    ]);
    for (const id of ['a', 'b']) {
      expect(await server.send(server.change(id))).toBe('applied');
    }
    expect(server.effects()).toEqual(['a', 'b']);
  } finally {
    await server.db.disconnect();
  }
});

test('a batch straddling the bucket cap splits cleanly across bucket 0 and overflow bucket 1', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const nearlyFull = keyOf('other').repeat(CHANGES_KNOWN_PER_MONTH - 1);
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone'}, ${nearlyFull}, ${now}, ${now}, ${null})
    `);
    for (const id of ['a', 'b', 'c']) await server.send(server.change(id));
    server.wait(8 * DAY_MS);
    expect(
      await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 25 })
    ).toBe(3);
    expect(await server.receipts()).toEqual([]);
    expect(await server.months()).toEqual([
      {
        id: '2026-12:acct:alice',
        keys: `${keyOf('a')}${keyOf('b')}${keyOf('c')}`,
      },
      { id: '2026-12:phone', keys: `${nearlyFull}${keyOf('a')}` },
      { id: '2026-12:phone#1', keys: `${keyOf('b')}${keyOf('c')}` },
    ]);
    for (const id of ['a', 'b', 'c']) {
      expect(await server.send(server.change(id))).toBe('applied');
    }
    expect(server.effects()).toEqual(['a', 'b', 'c']);
  } finally {
    await server.db.disconnect();
  }
});

test('a device that fills all monthly buckets pins extra receipts without dropping them or starving others', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const full = keyOf('other').repeat(CHANGES_KNOWN_PER_MONTH);
    for (let bucket = 0; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
      const id = bucket === 0 ? '2026-12:phone' : `2026-12:phone#${bucket}`;
      await server.db.run(sql`
        INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
        VALUES (${id}, ${full}, ${now}, ${now}, ${null})
      `);
    }
    expect(await server.send(server.change('pinned-1', 'phone'))).toBe(
      'applied'
    );
    server.wait(1_000);
    expect(await server.send(server.change('honest-1', 'tablet'))).toBe(
      'applied'
    );
    server.wait(RECEIPT_KEPT_MS + 1);
    expect(
      await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 1 })
    ).toBe(0);
    expect(await server.receipts()).toEqual(['honest-1', 'pinned-1']);
    const [pinnedRow] = await server.db.query(sql<{ updated_at: string }>`
      SELECT updated_at FROM sync_engine_mutations_applied WHERE id = ${'pinned-1'}
    `);
    expect(pinnedRow?.updated_at).toBe(new Date(server.now()).toISOString());
    expect(
      await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 1 })
    ).toBe(1);
    expect(await server.receipts()).toEqual(['pinned-1']);
    expect(await server.send(server.change('pinned-1', 'phone'))).toBe(
      'applied'
    );
    expect(server.effects()).toEqual(['pinned-1', 'honest-1']);

    const monthLengths = await server.db.query(sql<{
      id: string;
      len: number;
    }>`
      SELECT id, LENGTH(keys) AS len FROM sync_engine_known_mutations
       WHERE id LIKE ${'2026-12:phone%'}
       ORDER BY id
    `);
    expect(monthLengths).toHaveLength(MAX_KNOWN_BUCKETS_PER_MONTH);
    for (const row of monthLengths) {
      expect(Number(row.len)).toBe(KEY_LENGTH * CHANGES_KNOWN_PER_MONTH);
    }

    server.at('2028-02-01T00:00:00.000Z');
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(await server.months()).toEqual([]);
  } finally {
    await server.db.disconnect();
  }
});

test('overflow buckets stay known until the end of the thirteenth month and are forgotten afterward', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone#3'}, ${keyOf('overflow-1')}, ${now}, ${now}, ${null})
    `);
    server.at('2028-01-31T23:59:59.999Z');
    await server.forget();
    expect(
      await isSettledMutation(
        server.db,
        { id: 'overflow-1', clientId: 'phone' },
        server.now()
      )
    ).toBe(true);
    expect(await server.send(server.change('overflow-1', 'phone'))).toBe(
      'applied'
    );
    expect(server.effects()).toEqual([]);
    server.at('2028-02-01T00:00:00.000Z');
    await server.forget();
    expect(await server.months()).toEqual([]);
    expect(
      await isSettledMutation(
        server.db,
        { id: 'overflow-1', clientId: 'phone' },
        server.now()
      )
    ).toBe(false);
  } finally {
    await server.db.disconnect();
  }
});

test.each([
  ['a phone whose clock is a year behind', -365 * DAY_MS],
  ['a phone whose clock is ten minutes ahead', 10 * 60_000],
  ['a phone whose clock is six days ahead', 6 * DAY_MS],
  ['a phone whose clock is a year ahead', 365 * DAY_MS],
])('%s cannot save a change twice', async (_phone, aheadMs) => {
  const server = await openServerThatForgets(START);
  try {
    const change = server.change('first', 'phone', aheadMs);
    expect(await server.send(change)).toBe('applied');
    const keptMs = Math.max(aheadMs, 0) + RECEIPT_KEPT_MS;
    for (const days of [8, 38, 218]) {
      server.at(START);
      server.wait(days * DAY_MS);
      await server.forget();
      expect(await server.receipts()).toEqual(
        days * DAY_MS < keptMs ? ['first'] : []
      );
      expect(await server.send(change)).toBe('applied');
    }
    expect(server.effects()).toEqual(['first']);
  } finally {
    await server.db.disconnect();
  }
});

// regression: clock-a-week-ahead-saves-twice
test.each([5, 6, 7, 8, 38, 200, 350])(
  'a phone whose clock is %i days ahead cannot save a change twice once its date has come',
  async (days) => {
    const server = await openServerThatForgets(START);
    try {
      const change = server.change('first', 'phone', days * DAY_MS);
      expect(await server.send(change)).toBe('applied');
      for (const wait of [days - 0.5, 1, 7, 30]) {
        server.wait(wait * DAY_MS);
        await server.forget();
        expect(await server.send(change)).toBe('applied');
        expect(server.effects()).toEqual(['first']);
      }
      expect(await server.receipts()).toEqual([]);
    } finally {
      await server.db.disconnect();
    }
  }
);

test('a phone whose clock is years ahead does not keep its receipts for years', async () => {
  const server = await openServerThatForgets(START);
  try {
    const change = server.change('first', 'phone', 401 * DAY_MS);
    expect(await server.send(change)).toBe('applied');
    server.wait(RECEIPT_KEPT_MS);
    await server.forget();
    expect(await server.receipts()).toEqual([]);
    expect(await server.send(change)).toBe('applied');
    expect(server.effects()).toEqual(['first']);
  } finally {
    await server.db.disconnect();
  }
});

test('only a change that claims to be from the last day skips the lookup', () => {
  const now = Date.parse(START);
  const looksUp = (aheadMs: number) =>
    mayOutliveItsReceipt(new Date(now + aheadMs).toISOString(), now);
  expect(looksUp(0)).toBe(false);
  expect(looksUp(-DAY_MS)).toBe(false);
  expect(looksUp(-DAY_MS - 1)).toBe(true);
  expect(looksUp(5 * 60_000)).toBe(false);
  expect(looksUp(5 * 60_000 + 1)).toBe(true);
  expect(mayOutliveItsReceipt('yesterday', now)).toBe(true);
});
