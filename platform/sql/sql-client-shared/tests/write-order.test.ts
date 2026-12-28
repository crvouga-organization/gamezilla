import { describe, expect, test } from 'bun:test';
import {
  createWriteOrder,
  type WriteKind,
} from '@platform/sql-client-shared/write-order';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function openOrder() {
  const inOrder = createWriteOrder();
  const started: string[] = [];
  const ends = new Map<string, PromiseWithResolvers<string>>();
  return {
    started,
    ask: (kind: WriteKind, name: string): Promise<string> =>
      inOrder(kind, () => {
        started.push(name);
        const end = Promise.withResolvers<string>();
        ends.set(name, end);
        return end.promise;
      }),
    finish: async (name: string): Promise<void> => {
      ends.get(name)?.resolve(name);
      await settle();
    },
    fail: async (name: string): Promise<void> => {
      ends.get(name)?.reject(new Error(name));
      await settle();
    },
  };
}

describe('what one client saves', () => {
  test('starts at once while no background transaction runs', () => {
    const { ask, started } = openOrder();
    void ask('save', 'save-1');
    void ask('bookkeeping', 'bookkeeping-2');
    void ask('urgent', 'urgent-3');
    void ask('transaction', 'transaction-4');
    expect(started).toEqual([
      'save-1',
      'bookkeeping-2',
      'urgent-3',
      'transaction-4',
    ]);
  });

  test('waits for the transactions that were asked for before it', async () => {
    const { ask, started, finish } = openOrder();
    void ask('transaction', 'transaction-1');
    void ask('transaction', 'transaction-2');
    void ask('save', 'save-3');
    void ask('bookkeeping', 'bookkeeping-4');
    void ask('transaction', 'transaction-5');
    expect(started).toEqual(['transaction-1']);
    await finish('transaction-1');
    expect(started).toEqual(['transaction-1', 'transaction-2']);
    await finish('transaction-2');
    expect(started.slice(2)).toEqual([
      'save-3',
      'bookkeeping-4',
      'transaction-5',
    ]);
  });

  test('is not held up by a transaction that failed', async () => {
    const { ask, started, fail } = openOrder();
    const failure = expect(ask('transaction', 'transaction-1')).rejects;
    const failed = failure.toThrow('transaction-1');
    void ask('save', 'save-2');
    await fail('transaction-1');
    await failed;
    expect(started).toEqual(['transaction-1', 'save-2']);
  });

  test('keeps its place when the end of a transaction asks for more', async () => {
    const { ask, started, finish } = openOrder();
    const first = ask('transaction', 'transaction-1');
    void first.then(() => ask('save', 'save-3'));
    void ask('save', 'save-2');
    await finish('transaction-1');
    expect(started).toEqual(['transaction-1', 'save-2', 'save-3']);
  });
});

describe('what a person does', () => {
  test('passes background transactions and bookkeeping', () => {
    const { ask, started } = openOrder();
    void ask('transaction', 'transaction-1');
    void ask('transaction', 'transaction-2');
    void ask('bookkeeping', 'bookkeeping-3');
    void ask('urgent', 'urgent-4');
    expect(started).toEqual(['transaction-1', 'urgent-4']);
  });

  test('passes no save, and goes before the transactions behind that save', async () => {
    const { ask, started, finish } = openOrder();
    void ask('transaction', 'transaction-1');
    void ask('save', 'save-2');
    void ask('transaction', 'transaction-3');
    void ask('urgent', 'urgent-4');
    expect(started).toEqual(['transaction-1']);
    await finish('transaction-1');
    expect(started).toEqual([
      'transaction-1',
      'save-2',
      'urgent-4',
      'transaction-3',
    ]);
  });
});
