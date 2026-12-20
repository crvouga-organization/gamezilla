import { afterEach, expect, test } from 'bun:test';
import type { Keyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemoryTx } from '@pkgs/kv-root-shared-ts/impl-in-memory-tx';
import type { Kv, KvRecord } from '@pkgs/kv-root-shared-ts/interface';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { useAnalysisNotebook } from '../src/analysis-notebook';

afterEach(cleanup);

type Storage = Map<Keyword, KvRecord>;
type Notebook = ReturnType<typeof useAnalysisNotebook>;

function independentClient(storage: Storage): Kv {
  const client = new KvImplInMemoryTx(storage);
  return {
    get: (key) => client.get(key),
    put: (key, value) => client.put(key, value),
    zap: (key) => client.zap(key),
    tx: (run) => run(client),
  };
}

function open(storage: Storage, owner: string, record: string) {
  const books: Notebook[] = [];
  function Reader() {
    books.push(useAnalysisNotebook(owner, record));
    return null;
  }
  render(() => (
    <KvProvider value={independentClient(storage)}>
      <Reader />
    </KvProvider>
  ));
  const book = books[0];
  if (!book) throw new Error('Missing notebook');
  return book;
}

async function settled(books: Notebook[]) {
  await waitFor(
    () => {
      flush();
      for (const book of books) expect(book.pending()).toBe(false);
    },
    { interval: 1 }
  );
  for (const book of books) expect(book.error()).toBeNull();
  return books.map((book) => book.entries());
}

test('independent clients saving at once preserve every record and owner on reload', async () => {
  const storage: Storage = new Map();
  const openAll = () => [
    open(storage, 'alice', 'one'),
    open(storage, 'alice', 'two'),
    open(storage, 'bob', 'one'),
  ];
  const books = openAll();
  await settled(books);
  const expected = books.map((book, index) => {
    const line = { before: 'start', index: 0, actions: [String(index)] };
    book.save(line);
    return [line];
  });
  expect(await settled(books)).toEqual(expected);
  cleanup();
  expect(await settled(openAll())).toEqual(expected);
});

const first = { index: 0, before: 'start', actions: ['a'] };
const second = { ...first, actions: ['b'] };
const third = { ...first, actions: ['c'] };

test('independent clients saving distinct lines in one game keep both on reload', async () => {
  const storage: Storage = new Map();
  const reopen = () => open(storage, 'alice', 'one');
  const a = reopen();
  const b = reopen();
  await settled([a, b]);
  a.save(first);
  b.save(second);
  await settled([a, b]);
  cleanup();
  expect(await settled([reopen()])).toEqual([[first, second]]);
});

test('a concurrent save in one game does not resurrect a removed line on reload', async () => {
  const storage: Storage = new Map();
  const reopen = () => open(storage, 'alice', 'one');
  const original = reopen();
  original.save(first);
  original.save(second);
  await settled([original]);
  cleanup();
  const removing = reopen();
  const adding = reopen();
  expect(await settled([removing, adding])).toEqual([
    [first, second],
    [first, second],
  ]);
  removing.remove(first);
  adding.save(third);
  await settled([removing, adding]);
  cleanup();
  expect(await settled([reopen()])).toEqual([[second, third]]);
});
