import { expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { notebookKey } from '../src/analysis-notebook';
import { reviewBuckets, storeIndex } from '../src/notebook-index';
import { readDueGames } from '../src/notebook-queue';

const attr = asKeyword('game.analysis/variations');
const line = {
  index: 0,
  before: 'private position',
  actions: ['private move'],
  notes: { 0: 'private note' },
};
const options = {
  timers: { setTimeout: queueMicrotask },
  owner: 'alice',
  gameId: 'example',
  now: 10,
  cancelled: () => false,
};
const empty = { games: [], next: Infinity, failed: 0 };

function review(due: number) {
  return { due, last: 0, streak: 1, misses: 0 };
}

function save(
  kv: KvImplInMemory,
  id: string,
  entries: readonly unknown[],
  { owner = options.owner, gameId = options.gameId } = {}
) {
  const scope = JSON.stringify([owner, JSON.stringify([gameId, id])]);
  return kv.put(notebookKey(scope), { [attr]: { [scope]: entries } });
}

test('counts each due line and seat once and returns only game summaries, oldest first', async () => {
  const kv = new KvImplInMemory();
  const both = { ...line, practice: { white: review(8), black: review(5) } };
  await save(kv, 'a', [
    both,
    both,
    { ...line, index: 1, practice: { white: review(10), black: review(11) } },
  ]);
  await save(kv, 'b', [{ ...line, practice: { blue: review(0) } }]);
  await save(kv, 'c', [{ ...line, practice: { red: review(12) } }]);
  await save(kv, 'd', [line]);
  const ids = ['a', 'b', 'c', 'd', 'a', 'missing'];
  const read = (now: number) => readDueGames(kv, { ...options, ids, now });
  const current = await read(10);
  expect(current).toEqual({
    games: [
      { id: 'b', due: 0, count: 1 },
      { id: 'a', due: 5, count: 3 },
    ],
    next: 11,
    failed: 0,
  });
  const later = await read(11);
  expect(later.games[1]?.count).toBe(4);
  expect(later.next).toBe(12);
  const last = await read(12);
  expect(last.games[2]).toEqual({ id: 'c', due: 12, count: 1 });
  expect(last.next).toBe(Infinity);
});

test('isolates owners, game types and requested records, skipping blank keys', async () => {
  let reads = 0;
  const kv = new KvImplInMemory({
    onFault: () => {
      reads++;
      return null;
    },
  });
  const entries = [{ ...line, practice: { white: review(5) } }];
  await save(kv, 'a', entries, { owner: 'bob' });
  await save(kv, 'a', entries, { gameId: 'other' });
  await save(kv, 'b', entries);
  reads = 0;
  const ids = ['a', '', '  ', 'a'];
  const skipped = await readDueGames(kv, { ...options, ids, owner: '  ' });
  const blankGame = await readDueGames(kv, { ...options, ids, gameId: '' });
  const result = await readDueGames(kv, { ...options, ids });
  expect(skipped).toEqual(empty);
  expect(blankGame).toEqual(empty);
  expect(result).toEqual(empty);
  expect(reads).toBe(1);
});

test('cancellation skips pending work and discards the in-flight read', async () => {
  const kv = new KvImplInMemory();
  await save(kv, 'a', [{ ...line, practice: { white: review(5) } }]);
  let reads = 0;
  const get = kv.get.bind(kv);
  kv.get = (key) => {
    reads++;
    return get(key);
  };
  const read = (cancelled: () => boolean) =>
    readDueGames(kv, { ...options, ids: ['a', 'b', 'c'], cancelled });
  const before = await read(() => true);
  expect(before).toEqual(empty);
  expect(reads).toBe(0);
  const during = await read(() => reads > 0);
  expect(during).toEqual(empty);
  expect(reads).toBe(1);
});

test('counts failed games once, continues reading and recovers on retry', async () => {
  const kv = new KvImplInMemory();
  const entries = [{ ...line, practice: { white: review(5) } }];
  await save(kv, 'a', entries);
  await save(kv, 'bad', [{ ...line, actions: [] }]);
  await save(kv, 'b', entries);
  const ids = ['a', 'bad', 'bad', 'b'];
  const read = () => readDueGames(kv, { ...options, ids });
  kv.armFault(new Error('unavailable'));
  const partial = await read();
  expect(partial).toEqual({
    games: [{ id: 'b', due: 5, count: 1 }],
    failed: 2,
    next: Infinity,
  });
  await save(kv, 'bad', entries);
  const recovered = await read();
  expect(recovered.failed).toBe(0);
  expect(recovered.games.map((game) => game.id)).toEqual(['a', 'bad', 'b']);
});

test('large queues bound concurrent reads, preserve ties and cancel before another batch', async () => {
  const kv = new KvImplInMemory();
  const ids = Array.from({ length: 21 }, (_, i) => String(i));
  for (const id of ids)
    await save(kv, id, [{ ...line, practice: { white: review(5) } }]);
  const get = kv.get.bind(kv);
  let reads = 0;
  let active = 0;
  let peak = 0;
  let cancel = false;
  kv.get = async (key) => {
    const sequence = ++reads;
    peak = Math.max(peak, ++active);
    const value = await get(key);
    if (sequence % 2 === 0) await Promise.resolve();
    active--;
    return value;
  };
  const result = await readDueGames(kv, { ...options, ids });
  expect(peak).toBe(8);
  expect(result.games.map((game) => game.id)).toEqual(ids);
  reads = 0;
  const pending = readDueGames(kv, {
    ...options,
    ids,
    cancelled: () => cancel,
  });
  cancel = true;
  expect(await pending).toEqual(empty);
  expect(reads).toBe(8);
});

test('large archives yield during migration then read only owner-scoped due dates, including empty slots', async () => {
  let reads = 0;
  const kv = new KvImplInMemory({
    onFault: () => {
      reads++;
      return null;
    },
  });
  const ids = Array.from({ length: 500 }, (_, i) => String(i));
  const entries = [
    { ...line, practice: { white: review(8), black: review(12) } },
  ];
  await save(kv, '4', entries);
  await save(kv, '9', entries);
  let yields = 0;
  const timers = {
    setTimeout(fn: () => void, delay: number) {
      expect(delay).toBe(0);
      yields++;
      queueMicrotask(fn);
    },
  };
  const initial = await readDueGames(kv, { ...options, ids, timers });
  expect(yields).toBeGreaterThan(8);
  expect(initial.games.map((game) => game.id)).toEqual(['4', '9']);
  expect(initial.next).toBe(12);
  reads = 0;
  const warm = await readDueGames(kv, {
    ...options,
    ids: ids.toReversed(),
    now: 12,
  });
  expect(reads).toBeLessThanOrEqual(16);
  expect(warm.games.map((game) => [game.id, game.count])).toEqual([
    ['9', 2],
    ['4', 2],
  ]);
  expect(warm.next).toBe(Infinity);
  const bucket = reviewBuckets(options.owner, options.gameId)('4');
  expect(JSON.stringify(await kv.get(bucket.key))).not.toContain('private');
  await kv.put(bucket.key, { [attr]: 'damaged' });
  expect(await readDueGames(kv, { ...options, ids })).toEqual(initial);
  expect(await readDueGames(kv, { ...options, ids, owner: 'bob' })).toEqual(
    empty
  );
  expect(await readDueGames(kv, { ...options, ids, gameId: 'other' })).toEqual(
    empty
  );
});

test('cancelling the backfill at a task boundary discards partial results and allows resumption', async () => {
  const kv = new KvImplInMemory();
  const ids = Array.from({ length: 240 }, (_, i) => String(i));
  const entries = [{ ...line, practice: { white: review(1) } }];
  await save(kv, '0', entries);
  let stop = false;
  const timers = {
    setTimeout(fn: () => void) {
      stop = true;
      queueMicrotask(fn);
    },
  };
  expect(
    await readDueGames(kv, { ...options, ids, timers, cancelled: () => stop })
  ).toEqual(empty);
  expect(stop).toBe(true);
  expect((await readDueGames(kv, { ...options, ids })).games).toEqual([
    { id: '0', count: 1, due: 1 },
  ]);
});

test('an out-of-range cached date is rebuilt before practice tries to display it', async () => {
  const kv = new KvImplInMemory();
  const ids = Array.from({ length: 40 }, (_, i) => String(i));
  const bucket = reviewBuckets(options.owner, options.gameId)('4');
  await save(kv, '4', [{ ...line, practice: { white: review(5) } }]);
  await storeIndex(kv, bucket, {
    scope: bucket.scope,
    items: { $4: [Number.MAX_SAFE_INTEGER] },
  });
  const result = await readDueGames(kv, { ...options, ids });
  expect(result.games).toEqual([{ id: '4', count: 1, due: 5 }]);
  expect(result.next).toBe(Infinity);
});
