import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  attachQueryProjector,
  type QueryProjection,
} from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createSqlWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { withWatchProgram } from '@platform/sync-engine-snapshots-client/sql-watch';
import { WatchRows } from '@platform/sync-engine-snapshots-client/sql-watch-rows';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { fakeSqlClient } from './fake-sql-client';

type Row = { id: number; label: string };

function rows(length: number): Row[] {
  return Array.from({ length }, (_, id) => ({ id, label: String(id) }));
}

function fixture(
  initial: Row[],
  fallback: () => Promise<Row[]> = async () => []
) {
  const db = fakeSqlClient({
    query: fallback,
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
  });
  const bus = createTableChangeBus();
  const requests: QueryProjection[] = [];
  const bases: (string | null)[] = [];
  const forgotten: string[] = [];
  const replies: unknown[] = [initial];
  let version = 0;
  attachQueryProjector(db, {
    version: () => String(++version),
    read: async ({ projection }) => {
      requests.push(projection);
      if (projection.kind === 'forget') forgotten.push(projection.base);
      if (projection.kind !== 'watch') return null;
      bases.push(projection.base);
      return replies.shift();
    },
  });
  const registry = createSqlWatchRegistry({
    db,
    bus,
    timers: createHarnessClock().timers,
    scheduleNotify: undefined,
  });
  const open = () =>
    registry.watch(
      sql<Row>`SELECT id, created_at AS label FROM notes ORDER BY id`
    );
  const emit = () => bus.emit(['notes']);
  return { open, registry, replies, bases, forgotten, emit, requests, bus };
}

async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

test('only the last subscriber releases the latest worker snapshot', async () => {
  const { open, requests, replies, emit } = fixture(rows(300));
  const stop = open().subscribe(() => {});
  const close = open().subscribe(() => {});
  await settle();
  stop();
  replies.push({ base: '1', length: 300, changes: [] });
  emit();
  await settle();
  close();
  expect(requests).toEqual([
    { kind: 'watch', base: null, version: '1' },
    { kind: 'watch', base: '1', version: '2' },
    { kind: 'forget', base: '2' },
  ]);
});

test('sparse publication and shared readers leave untouched rows alone', async () => {
  const initial = rows(5000);
  let visits = 0;
  const first = initial[0];
  Object.defineProperty(initial, 0, {
    get: () => {
      visits++;
      return first;
    },
  });
  const { open, replies, emit } = fixture(initial);
  const one = open();
  const two = open();
  const stop = one.subscribe(() => {});
  const close = two.subscribe(() => {});
  await settle();
  const original = one.getSnapshot();
  visits = 0;
  replies.push({
    base: '1',
    length: initial.length,
    changes: [[2499, { id: 2499, label: 'new' }]],
  });
  emit();
  await settle();
  expect(one.getHydrated()).toBe(true);
  expect(two.getSnapshot()[2499]?.label).toBe('new');
  expect(one.getSnapshot()).toBe(two.getSnapshot());
  expect(visits).toBe(0);
  expect(original[2499]?.label).toBe('2499');
  expect(one.getSnapshot()[0]).toBe(first);
  stop();
  close();
});

test('moves use the unmodified base across pages, growth and clipped tails', async () => {
  const initial = rows(256);
  const { open, replies, emit, bases } = fixture(initial);
  const sub = open();
  const stop = sub.subscribe(() => {});
  await settle();
  const a = sub.getSnapshot();
  const changed = { label: 'edited', id: 128 };
  replies.push(
    {
      base: '1',
      length: 257,
      changes: [
        [0, 255],
        [127, 0],
        [128, changed],
        [255, 127],
        [256, 128],
      ],
    },
    {
      base: '2',
      length: 129,
      changes: [
        [0, 256],
        [128, 0],
      ],
    },
    { base: '3', length: 130, changes: [[129, 128]] },
    { base: '4', length: 0, changes: [] }
  );
  emit();
  await settle();
  const b = sub.getSnapshot();
  expect(b[0]).toBe(a[255]);
  expect(b[127]).toBe(a[0]);
  expect(b[128]).toBe(changed);
  expect(b[255]).toBe(a[127]);
  expect(b[256]).toBe(a[128]);
  expect(Object.keys(b[128] ?? {})).toEqual(['label', 'id']);
  emit();
  await settle();
  const c = sub.getSnapshot();
  expect(c).toHaveLength(129);
  expect(c[0]).toBe(a[128]);
  expect(c[128]).toBe(a[255]);
  emit();
  await settle();
  expect(sub.getSnapshot()[129]).toBe(a[255]);
  expect(c[129]).toBeUndefined();
  emit();
  await settle();
  expect(sub.getSnapshot()).toEqual([]);
  expect(b).toHaveLength(257);
  expect(b[128]).toBe(changed);
  expect(a).toEqual(rows(256));
  expect(bases).toEqual([null, '1', '2', '3', '4']);
  stop();
});

test('a projected watch reads the first matching table per commit and catches up after a later commit', async () => {
  const { open, replies, bases, bus } = fixture(rows(1));
  const sub = open();
  const stop = sub.subscribe(() => {});
  try {
    await settle();
    const first = Symbol();
    replies.push(rows(2));
    bus.emit(['other'], first);
    bus.emit(['notes'], first);
    bus.emit(['notes'], first);
    await settle();
    expect(bases).toEqual([null, '1']);
    expect(sub.getSnapshot()).toHaveLength(2);

    const held = Promise.withResolvers<Row[]>();
    replies.push(held.promise, rows(4));
    bus.emit(['notes'], Symbol());
    bus.emit(['notes'], Symbol());
    expect(bases).toEqual([null, '1', '2']);
    held.resolve(rows(3));
    await settle();
    expect(bases).toEqual([null, '1', '2', '3']);
    expect(sub.getSnapshot()).toHaveLength(4);
  } finally {
    stop();
  }
});

test('overlapping changes coalesce behind the in-flight patch and its full-read fallback', async () => {
  const rescue = Promise.withResolvers<Row[]>();
  const { open, replies, emit, forgotten, bases } = fixture(
    rows(300),
    () => rescue.promise
  );
  const sub = open();
  let published = 0;
  const stop = sub.subscribe(() => published++);
  await settle();
  const before = sub.getSnapshot();
  const held = Promise.withResolvers<unknown>();
  replies.push(held.promise, rows(300));
  emit();
  emit();
  emit();
  expect(bases).toEqual([null, '1']);
  held.resolve({
    base: '1',
    length: 300,
    changes: [
      [1, { id: 1, label: 'partial' }],
      [299, 300],
    ],
  });
  await settle();
  emit();
  expect(forgotten).toEqual(['2']);
  expect(sub.getSnapshot()).toBe(before);
  expect(bases).toEqual([null, '1']);
  const changed = rows(300);
  changed[2] = { id: 2, label: 'rescued' };
  rescue.resolve(changed);
  await settle();
  expect(bases).toEqual([null, '1', null]);
  expect(sub.getSnapshot()[1]).toBe(before[1]);
  expect(sub.getSnapshot()[2]?.label).toBe('2');
  expect(published).toBe(3);
  stop();
});

test('an old projected read finishing after reopen cannot replace the new base', async () => {
  const { open, replies, emit, forgotten, bases } = fixture(rows(300));
  const old = open();
  const stop = old.subscribe(() => {});
  await settle();
  const held = Promise.withResolvers<unknown>();
  replies.push(held.promise, rows(500));
  emit();
  stop();
  const current = open();
  const close = current.subscribe(() => {});
  await settle();
  const before = current.getSnapshot();
  held.resolve({ base: '1', length: 300, changes: [[0, 299]] });
  await settle();
  expect(current.getSnapshot()).toBe(before);
  expect(current.getSnapshot()).toHaveLength(500);
  expect(forgotten).toEqual(['1', '2']);
  replies.push({ base: '3', length: 500, changes: [[0, 499]] });
  emit();
  await settle();
  expect(bases).toEqual([null, '1', null, '3']);
  expect(current.getSnapshot()[0]).toBe(before[499]);
  close();
});

test('successive sparse patches share every untouched page and reopen warm', async () => {
  const { open, replies, emit, bases } = fixture(rows(2000));
  const sub = open();
  const stop = sub.subscribe(() => {});
  await settle();
  const start = sub.getRowPages?.();
  if (!start) throw new Error('expected paged SQL read');
  for (let i = 1; i <= 1024; i++) {
    replies.push({
      base: String(i),
      length: 2000,
      changes: [[0, { id: 0, label: String(i) }]],
    });
    emit();
    await settle();
  }
  const end = sub.getRowPages?.();
  expect(end).toHaveLength(start.length);
  expect(end?.[0]).not.toBe(start[0]);
  expect(end?.[0]?.[0]?.label).toBe('1024');
  expect(start[0]?.[0]?.label).toBe('0');
  for (let i = 1; i < start.length; i++) expect(end?.[i]).toBe(start[i]);
  stop();
  const warm = open();
  const close = warm.subscribe(() => {});
  expect(warm.getRowPages?.()).toBe(end);
  expect(warm.getHydrated()).toBe(true);
  expect(bases).toHaveLength(1025);
  close();
});

test('redundant patches advance the version without invalidating the snapshot', async () => {
  const { open, replies, emit, bases } = fixture(rows(300));
  const sub = open();
  let publications = 0;
  const stop = sub.subscribe(() => publications++);
  await settle();
  const initial = sub.getSnapshot();
  replies.push(
    {
      base: '1',
      length: 300,
      changes: [
        [0, 0],
        [150, { label: '150', id: 150 }],
      ],
    },
    { base: '2', length: 299, changes: [] }
  );
  emit();
  await settle();
  expect(sub.getSnapshot()).toBe(initial);
  expect(publications).toBe(1);
  emit();
  await settle();
  expect(bases).toEqual([null, '1', '2']);
  expect(publications).toBe(2);
  expect(sub.getSnapshot()).toHaveLength(299);
  stop();
});

test('invalid changes, holes and gaps discard their version without partial publication', async () => {
  const malformed = [
    {
      length: 300,
      changes: [
        [0, 1],
        [0, 2],
      ],
    },
    {
      length: 300,
      changes: [
        [100, 1],
        [90, 2],
      ],
    },
    { length: 300, changes: [[0, -1]] },
    { length: 300, changes: [[300, 1]] },
    { length: 300, changes: [[0, null]] },
    { length: 302, changes: [[301, 1]] },
    { length: 302, changes: [[300, 1]] },
    { length: 300, changes: new Array<unknown>(1) },
  ];
  for (const patch of malformed) {
    const { open, replies, emit, forgotten } = fixture(rows(300), async () =>
      rows(300)
    );
    const sub = open();
    const stop = sub.subscribe(() => {});
    await settle();
    const before = sub.getSnapshot();
    replies.push({ base: '1', ...patch });
    emit();
    await settle();
    expect(forgotten).toEqual(['2']);
    expect(sub.getSnapshot()).toBe(before);
    stop();
  }
});

function prependWindow(original: Row[], base: number, size: number) {
  const head = Array.from({ length: size }, (_, index) => ({
    id: -base * 1000 - index,
    label: 'newest',
  }));
  const moves = Array.from({ length: original.length - size }, (_, index) => [
    index + size,
    index,
  ]);
  return {
    patch: {
      base: String(base),
      length: original.length,
      changes: [...head.entries(), ...moves],
    },
    expected: head.concat(original.slice(0, moves.length)),
  };
}

test('a newest-first window shares its interior pages through shifts and subsequent reads', async () => {
  const original = rows(512);
  const { open, replies, emit } = fixture(original);
  const sub = open();
  const stop = sub.subscribe(() => {});
  await settle();
  const middle = sub.getRowPages?.()[1];
  if (!middle) throw new Error('expected a middle page');
  let expected = original;
  let base = 1;
  for (const size of [1, 2, 125, 1]) {
    const shifted = prependWindow(expected, base, size);
    replies.push(shifted.patch);
    expected = shifted.expected;
    emit();
    await settle();
    expect(sub.getSnapshot()).toEqual(expected);
    expect(sub.getRowPages?.().includes(middle)).toBe(true);
    base++;
  }
  const moved = sub.getSnapshot();
  const edited = { id: 900, label: 'edited' };
  replies.push({
    base: String(base),
    length: 300,
    changes: [
      [0, 511],
      [1, edited],
      [129, 0],
      [299, 128],
    ],
  });
  emit();
  await settle();
  const clipped = sub.getSnapshot();
  expect(clipped).toHaveLength(300);
  expect(clipped[0]).toBe(moved[511]);
  expect(clipped[1]).toBe(edited);
  expect(clipped[129]).toBe(moved[0]);
  expect(clipped[299]).toBe(moved[128]);
  const pages = sub.getRowPages?.();
  const reloaded = structuredClone(clipped.slice());
  reloaded[299] = { id: 900, label: 'reloaded' };
  replies.push(reloaded);
  emit();
  await settle();
  expect(sub.getRowPages?.()[1]).toBe(pages?.[1]);
  expect(sub.getSnapshot()).toEqual(reloaded);
  expect(sub.getSnapshot()[1]).toBe(edited);
  expect(moved).toEqual(expected);
  stop();
});

test('full SQL replies reuse unchanged pages with nested fields and detect changes after them', () => {
  const input = Array.from({ length: 512 }, (_, id) => ({
    id,
    detail: { tags: ['a', 'b'], rank: id },
    status: 'ok',
  }));
  const index = WatchRows.initial(input);
  const same = structuredClone(input);
  expect(index.replace(same)).toBe(index);
  const row = same[212];
  if (!row) throw new Error('missing test row');
  row.status = 'different';
  const changed = index.replace(same);
  expect(changed?.pages[0]).toBe(index.pages[0]);
  expect(changed?.pages[2]).toBe(index.pages[2]);
  expect(changed?.array()[212]?.status).toBe('different');
  expect(index.array()[212]?.status).toBe('ok');
  row.detail.tags[1] = 'c';
  row.status = 'ok';
  expect(index.replace(same)?.array()[212]?.detail.tags).toEqual(['a', 'c']);
});

test('a watch summary and a full read of the same SQL never share active or warm snapshots', async () => {
  const { registry, requests, replies } = fixture([
    { id: 1, label: 'summary' },
  ]);
  const query = sql<Row>`SELECT id, created_at AS label FROM notes ORDER BY id`;
  const compact = withWatchProgram(query, 'brief', 'program-test.js');
  replies.push([{ id: 1, label: 'full' }]);
  const summary = registry.watch(compact);
  const full = registry.watch(query);
  const stopSummary = summary.subscribe(() => {});
  const stopFull = full.subscribe(() => {});
  await settle();
  expect(summary.getSnapshot()[0]?.label).toBe('summary');
  expect(full.getSnapshot()[0]?.label).toBe('full');
  expect(requests[0]).toMatchObject({
    program: { module: 'program-test.js', name: 'brief' },
  });
  expect(requests[1]).not.toHaveProperty('program');
  stopFull();
  stopSummary();
  const reopen = registry.watch(query);
  const close = reopen.subscribe(() => {});
  expect(reopen.getSnapshot()[0]?.label).toBe('full');
  close();
});
