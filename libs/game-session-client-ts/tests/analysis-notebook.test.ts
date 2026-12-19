import { afterEach, expect, test } from 'bun:test';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createComponent, flush } from 'solid-js';
import { notebookKey, useAnalysisNotebook } from '../src/analysis-notebook';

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
