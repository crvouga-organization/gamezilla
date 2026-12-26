import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createComponent, flush } from 'solid-js';
import { notebookKey, useAnalysisNotebook } from '../src/analysis-notebook';
import { readDueGames } from '../src/notebook-queue';

afterEach(cleanup);
const attr = asKeyword('game.analysis/variations');
const first = { index: 0, before: 'start', actions: ['a', 'b'] };
const second = { ...first, actions: ['a', 'c'] };

function mount(kv: KvImplInMemory, owner = 'alice', record = 'one') {
  const books: ReturnType<typeof useAnalysisNotebook>[] = [];
  const view = render(() =>
    createComponent(KvProvider, {
      value: kv,
      get children() {
        books.push(useAnalysisNotebook(owner, record));
        return null;
      },
    })
  );
  const book = books[0];
  if (!book) throw new Error('Missing notebook');
  const settle = () =>
    waitFor(
      () => {
        flush();
        expect(book.pending()).toBe(false);
      },
      { interval: 1 }
    );
  return { ...book, settle, close: view.unmount };
}

test('rapid edits preserve insertion order and isolate owners, records and move roots', async () => {
  const kv = new KvImplInMemory();
  const alice = mount(kv, 'a:b', 'c');
  const bob = mount(kv, 'a', 'b:c');
  const other = mount(kv, 'a:b', 'other');
  const later = { ...first, index: 2 };
  const different = { ...first, before: 'other' };
  alice.save(first);
  bob.save(second);
  other.save(later);
  alice.save(second);
  alice.save(first);
  alice.save(later);
  alice.save(different);
  await Promise.all([alice.settle(), bob.settle(), other.settle()]);
  expect(alice.entries()).toEqual([first, second, later, different]);
  alice.remove({ ...first, actions: [...first.actions] });
  await alice.settle();
  expect(alice.entries()).toEqual([second, later, different]);
  const reloaded = mount(kv, 'a:b', 'c');
  const theirs = mount(kv, 'a', 'b:c');
  const another = mount(kv, 'a:b', 'other');
  await Promise.all([reloaded.settle(), theirs.settle(), another.settle()]);
  expect(reloaded.entries()).toEqual([second, later, different]);
  expect(theirs.entries()).toEqual([second]);
  expect(another.entries()).toEqual([later]);
});

test('stale editors merge changes and closing a notebook preserves a pending save', async () => {
  const kv = new KvImplInMemory();
  const a = mount(kv);
  const b = mount(kv);
  await Promise.all([a.settle(), b.settle()]);
  a.save(first);
  b.save(second);
  a.close();
  a.remove(first);
  await b.settle();
  expect(b.entries()).toEqual([first, second]);
  b.remove(second);
  await b.settle();
  const restored = mount(kv);
  await restored.settle();
  expect(restored.entries()).toEqual([first]);
});

test('full notebooks and long lines never evict existing work', async () => {
  const book = mount(new KvImplInMemory());
  const steps = Array.from({ length: 128 }, () => 'a');
  const full = Array.from({ length: 24 }, (_, index) => ({
    ...first,
    index,
    actions: steps,
  }));
  for (const line of full) book.save(line);
  await book.settle();
  expect(book.entries()).toEqual(full);
  book.save(second);
  await book.settle();
  expect(book.error()).toBe('full');
  expect(book.entries()).toEqual(full);
  book.save({ ...first, actions: steps });
  await book.settle();
  expect(book.error()).toBeNull();
  book.remove({ ...first, actions: steps });
  book.save({ ...first, actions: [...steps, 'b'] });
  await book.settle();
  expect(book.error()).toBe('full');
  expect(book.entries()).toEqual(full.slice(1));
  book.save(second);
  await book.settle();
  expect(book.error()).toBeNull();
  expect(book.entries()).toEqual([...full.slice(1), second]);
});

test('read and write faults can retry the exact change without a false save or deletion', async () => {
  const kv = new KvImplInMemory();
  kv.armFault(new Error('read'));
  const book = mount(kv);
  await book.settle();
  expect(book.error()).toBe('read');
  expect(book.ready()).toBe(false);
  book.retry();
  await book.settle();
  expect(book.ready()).toBe(true);
  kv.armFault(new Error('write'));
  const actions = [...first.actions];
  book.save({ ...first, actions });
  actions.push('d');
  await book.settle();
  expect(book.error()).toBe('write');
  expect(book.entries()).toEqual([]);
  book.retry();
  await book.settle();
  expect(book.entries()).toEqual([first]);
  kv.armFault(new Error('remove'));
  book.remove(first);
  await book.settle();
  expect(book.error()).toBe('write');
  expect(book.entries()).toEqual([first]);
  book.retry();
  await book.settle();
  expect(book.entries()).toEqual([]);
  expect(book.error()).toBeNull();
});

test('invalid data stays recoverable and does not affect another record', async () => {
  const kv = new KvImplInMemory();
  const scope = JSON.stringify(['alice', 'one']);
  const other = JSON.stringify(['alice', 'two']);
  const key = notebookKey(scope);
  const secondKey = notebookKey(other);
  expect(key).not.toBe(secondKey);
  const invalid = [{ ...first, actions: ['a', 1] }];
  await kv.put(key, {
    [attr]: { [scope]: invalid },
  });
  await kv.put(secondKey, {
    [attr]: { [other]: [second, first, second] },
  });
  const book = mount(kv);
  const valid = mount(kv, 'alice', 'two');
  await Promise.all([book.settle(), valid.settle()]);
  expect(book.error()).toBe('read');
  expect(book.ready()).toBe(false);
  expect(valid.entries()).toEqual([second, first]);
  valid.remove(second);
  await valid.settle();
  expect((await kv.get(key))?.[attr]).toEqual({
    [scope]: invalid,
  });
  expect((await kv.get(secondKey))?.[attr]).toEqual({
    [other]: [first],
  });
});

const day = 86_400_000;

test('clean practice advances on the due date, with no credit for early repeats', async () => {
  const kv = new KvImplInMemory();
  const book = mount(kv);
  book.save(first);
  let now = 1000;
  for (const [index, days] of [1, 3, 7, 14, 30, 30].entries()) {
    const due = now + days * day;
    book.record(first, 'white', 'clean', now);
    book.record(first, 'white', 'clean', due - 1);
    await book.settle();
    expect(book.entries()[0]?.practice?.white).toEqual({
      due,
      last: now,
      streak: index + 1,
      misses: 0,
    });
    now = due;
  }
});

test('help resets the interval immediately, counts misses and rejects older results', async () => {
  const book = mount(new KvImplInMemory());
  book.save(first);
  book.record(first, 'blue', 'clean', 100);
  book.record(first, 'blue', 'help', 200);
  book.record(first, 'blue', 'help', 300);
  book.record(first, 'blue', 'help', 250);
  book.record(first, 'blue', 'clean', 250);
  await book.settle();
  expect(book.entries()[0]?.practice?.blue).toEqual({
    due: 300,
    last: 300,
    streak: 0,
    misses: 2,
  });
  book.record(first, 'blue', 'clean', 301);
  book.record(first, 'blue', 'help', 300);
  await book.settle();
  expect(book.entries()[0]?.practice?.blue).toEqual({
    due: day + 301,
    last: 301,
    streak: 1,
    misses: 2,
  });
});

test('stale notebooks merge practice by side on the exact saved path', async () => {
  const kv = new KvImplInMemory();
  const a = mount(kv);
  const b = mount(kv);
  a.save(first);
  await Promise.all([a.settle(), b.settle()]);
  a.record(first, 'red', 'clean', 10);
  b.save(second);
  b.record(first, 'black', 'help', 5);
  await Promise.all([a.settle(), b.settle()]);
  a.record(first, 'black', 'clean', 6);
  a.record({ ...first, index: 1 }, 'white', 'clean', 20);
  a.record({ ...first, before: 'other' }, 'white', 'clean', 20);
  a.record({ ...first, actions: ['a'] }, 'white', 'clean', 20);
  a.record({ ...first, actions: ['a', 'd'] }, 'white', 'clean', 20);
  await a.settle();
  const restored = mount(kv);
  await restored.settle();
  expect(restored.entries()).toEqual([
    {
      ...first,
      practice: {
        red: { due: day + 10, last: 10, streak: 1, misses: 0 },
        black: { due: day + 6, last: 6, streak: 1, misses: 1 },
      },
    },
    second,
  ]);
});

test('retrying failed practice advances the original schedule and keeps another seat’s newer result', async () => {
  const kv = new KvImplInMemory();
  const book = mount(kv);
  book.save(first);
  book.record(first, 'white', 'clean', 10);
  book.record(first, 'black', 'help', 20);
  await book.settle();
  const other = mount(kv);
  await other.settle();
  const due = day + 10;
  kv.armFault(new Error('Failed to save practice'));
  book.record(first, 'white', 'clean', due);
  await book.settle();
  expect(book.error()).toBe('practice');
  expect(book.entries()[0]?.practice).toEqual({
    white: { last: 10, due, streak: 1, misses: 0 },
    black: { last: 20, due: 20, streak: 0, misses: 1 },
  });
  other.record(first, 'black', 'clean', due + 1);
  await other.settle();
  book.retry();
  await book.settle();
  expect(book.error()).toBeNull();
  const expected = {
    white: { last: due, due: due + 3 * day, streak: 2, misses: 0 },
    black: { last: due + 1, due: due + 1 + day, streak: 1, misses: 1 },
  };
  expect(book.entries()[0]?.practice).toEqual(expected);
  const restored = mount(kv);
  await restored.settle();
  expect(restored.entries()[0]?.practice).toEqual(expected);
});

test('practice retries snapshot the result and never restore a deleted line', async () => {
  const kv = new KvImplInMemory();
  const a = mount(kv);
  const b = mount(kv);
  a.save(first);
  await Promise.all([a.settle(), b.settle()]);
  const actions = [...first.actions];
  kv.armFault(new Error('record'));
  a.record({ ...first, actions }, 'red', 'help', 42);
  actions.push('c');
  await a.settle();
  expect(a.error()).toBe('practice');
  expect(a.entries()).toEqual([first]);
  a.retry();
  await a.settle();
  expect(a.error()).toBeNull();
  expect(a.entries()[0]?.practice?.red).toEqual({
    due: 42,
    last: 42,
    streak: 0,
    misses: 1,
  });
  kv.armFault(new Error('record'));
  a.record(first, 'white', 'clean', 55);
  await a.settle();
  expect(a.error()).toBe('practice');
  b.remove(first);
  await b.settle();
  a.retry();
  await a.settle();
  expect(a.error()).toBeNull();
  expect(a.entries()).toEqual([]);
  expect(
    await kv.get(notebookKey(JSON.stringify(['alice', 'one'])))
  ).toBeNull();
});

test('malformed practice and unknown seats leave valid lines and sides usable', async () => {
  const kv = new KvImplInMemory();
  const scope = JSON.stringify(['alice', 'one']);
  const white = { due: day, last: 0, streak: 1, misses: 0 };
  const practice = {
    white,
    black: { ...white, due: 'tomorrow' },
    red: { ...white, streak: -1 },
    blue: { ...white, misses: 0.5 },
    yellow: white,
  };
  await kv.put(notebookKey(scope), {
    [attr]: {
      [scope]: [
        { ...first, practice },
        { ...second, practice: null },
      ],
    },
  });
  const book = mount(kv);
  await book.settle();
  expect(book.error()).toBeNull();
  expect(book.entries()).toEqual([{ ...first, practice: { white } }, second]);
  book.record(first, 'black', 'help', 10);
  await book.settle();
  const restored = mount(kv);
  await restored.settle();
  expect(restored.entries()).toEqual([
    {
      ...first,
      practice: { white, black: { due: 10, last: 10, streak: 0, misses: 1 } },
    },
    second,
  ]);
});

test('private notes merge across stale notebooks without disturbing practice or matching branches', async () => {
  const kv = new KvImplInMemory();
  const a = mount(kv);
  const b = mount(kv);
  a.save(first);
  a.save(second);
  await Promise.all([a.settle(), b.settle()]);
  const writes = await Promise.all([
    a.annotate(first, 0, '  Starting idea  '),
    b.annotate(first, 2, 'Finish'),
    a.annotate(second, 1, 'Alternative'),
  ]);
  expect(writes).toEqual([true, true, true]);
  b.record(first, 'white', 'clean', 10);
  await b.settle();
  expect(await a.annotate(first, 1, 'First move')).toBe(true);
  a.save(first);
  await a.settle();
  const current = mount(kv);
  const other = mount(kv, 'bob');
  await Promise.all([current.settle(), other.settle()]);
  const practice = { white: { due: day + 10, last: 10, streak: 1, misses: 0 } };
  expect(current.entries()).toEqual([
    {
      ...first,
      practice,
      notes: { 0: 'Starting idea', 1: 'First move', 2: 'Finish' },
    },
    { ...second, notes: { 1: 'Alternative' } },
  ]);
  expect(other.entries()).toEqual([]);
  expect(await b.annotate(first, 1, ' \n ')).toBe(true);
  expect(b.entries()[0]).toEqual({
    ...first,
    practice,
    notes: { 0: 'Starting idea', 2: 'Finish' },
  });
  expect(await a.annotate(second, 1, '')).toBe(true);
  expect(a.entries()[1]).toEqual(second);
});

test('note limits apply to trimmed UTF-16 text and ply indices include both ends', async () => {
  const book = mount(new KvImplInMemory());
  const full = '🌎'.repeat(120);
  book.save(first);
  expect(await book.annotate(first, 2, ` ${full} `)).toBe(true);
  expect(await book.annotate(first, 2, full)).toBe(true);
  expect(await book.annotate(first, 2, `${full}!`)).toBe(false);
  for (const ply of [-1, 1.5, 3, Infinity, NaN])
    expect(await book.annotate(first, ply, 'Invalid')).toBe(false);
  expect(await book.annotate(second, 1, 'Missing')).toBe(false);
  expect(book.entries()).toEqual([{ ...first, notes: { 2: full } }]);
});

test('failed comments can retry against fresh storage and cannot restore deleted lines', async () => {
  const kv = new KvImplInMemory();
  const a = mount(kv);
  const b = mount(kv);
  a.save(first);
  await Promise.all([a.settle(), b.settle()]);
  kv.armFault(new Error('write'));
  const actions = [...first.actions];
  const attempt = a.annotate({ ...first, actions }, 1, 'Try again');
  actions.push('c');
  expect(await attempt).toBe(false);
  expect(a.error()).toBe('write');
  expect(a.entries()).toEqual([first]);
  expect(await b.annotate(first, 0, 'Start')).toBe(true);
  a.retry();
  await a.settle();
  expect(a.entries()[0]?.notes).toEqual({ 0: 'Start', 1: 'Try again' });
  b.remove(first);
  await b.settle();
  expect(await a.annotate(first, 2, 'Too late')).toBe(false);
  expect(a.entries()).toEqual([]);
  expect(
    await kv.get(notebookKey(JSON.stringify(['alice', 'one'])))
  ).toBeNull();
});

test('malformed note maps and invalid keys do not hide valid comments or lines', async () => {
  const kv = new KvImplInMemory();
  const scope = JSON.stringify(['alice', 'one']);
  const notes = {
    0: '  Plan  ',
    1: false,
    2: 'x'.repeat(241),
    '00': 'Alias',
    3: 'Late',
    '-1': 'Bad',
  };
  await kv.put(notebookKey(scope), {
    [attr]: {
      [scope]: [
        { ...first, notes },
        { ...second, notes: ['bad'] },
      ],
    },
  });
  const book = mount(kv);
  await book.settle();
  expect(book.error()).toBeNull();
  expect(book.entries()).toEqual([{ ...first, notes: { 0: 'Plan' } }, second]);
  expect(await book.annotate(first, 0, ' ')).toBe(true);
  const restored = mount(kv);
  await restored.settle();
  expect(restored.entries()).toEqual([first, second]);
});

test('save, review and removal invalidate a warm archive including previously empty games', async () => {
  const kv = new KvImplInMemory();
  const owner = 'alice';
  const gameId = 'example';
  const book = mount(kv, owner, JSON.stringify([gameId, '0']));
  const ids = Array.from({ length: 60 }, (_, i) => String(i));
  const read = (now: number) =>
    readDueGames(kv, {
      timers: { setTimeout: queueMicrotask },
      ids,
      owner,
      gameId,
      now,
      cancelled: () => false,
    });
  await book.settle();
  expect((await read(1)).games).toEqual([]);
  book.save(first);
  await book.settle();
  book.record(first, 'white', 'clean', 10);
  await book.settle();
  const scheduled = await read(10);
  expect(scheduled.next).toBe(86_400_010);
  const due = await read(scheduled.next);
  expect(due.games).toEqual([{ id: '0', due: scheduled.next, count: 1 }]);
  book.record(first, 'white', 'clean', scheduled.next);
  await book.settle();
  expect((await read(scheduled.next)).next).toBeGreaterThan(scheduled.next);
  book.remove(first);
  await book.settle();
  expect((await read(Number.MAX_SAFE_INTEGER)).games).toEqual([]);
});
