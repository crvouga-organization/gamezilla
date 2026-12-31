import { describe, expect, test } from 'bun:test';
import {
  createWriteOrder,
  type LetNextStart,
  type WriteKind,
} from '@platform/sql-client-shared/write-order';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

function openOrder() {
  const { inOrder, letGo } = createWriteOrder();
  const started: string[] = [];
  const told = new Map<string, AbortSignal>();
  const lets = new Map<string, LetNextStart>();
  const ends = new Map<string, PromiseWithResolvers<string>>();
  return {
    started,
    letGo,
    wasTold: (name: string): unknown => told.get(name)?.reason,
    ask: (kind: WriteKind, name: string): Promise<string> =>
      inOrder(kind, (signal, letNextStart) => {
        started.push(name);
        told.set(name, signal);
        lets.set(name, letNextStart);
        const end = Promise.withResolvers<string>();
        ends.set(name, end);
        return end.promise;
      }),
    isBeingSaved: (name: string) => lets.get(name)?.(),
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
  test('starts at once while no transaction runs', () => {
    const { ask, started } = openOrder();
    void ask('save', 'save-1');
    void ask('bookkeeping', 'bookkeeping-2');
    void ask('transaction', 'transaction-3');
    expect(started).toEqual(['save-1', 'bookkeeping-2', 'transaction-3']);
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
    expect(started.slice(1)).toEqual(['save-2', 'urgent-4']);
    await finish('urgent-4');
    expect(started.slice(3)).toEqual(['transaction-3']);
  });

  test('holds back what is asked later until it is being saved, failed or done', async () => {
    const { ask, started, isBeingSaved, fail, finish } = openOrder();
    void ask('urgent', 'urgent-1');
    const failing = Promise.allSettled([ask('urgent', 'urgent-2')]);
    void ask('urgent', 'urgent-3');
    void ask('save', 'save-4');
    void ask('transaction', 'transaction-5');
    expect(started).toEqual(['urgent-1']);
    isBeingSaved('urgent-1');
    expect(started.slice(1)).toEqual(['urgent-2']);
    await finish('urgent-1');
    expect(started).toHaveLength(2);
    await fail('urgent-2');
    await failing;
    expect(started.slice(2)).toEqual(['urgent-3']);
    await finish('urgent-3');
    expect(started.slice(3)).toEqual(['save-4', 'transaction-5']);
  });

  test('goes again in its place unless something later has started', async () => {
    const { ask, started, isBeingSaved, finish } = openOrder();
    void ask('urgent', 'urgent-1');
    const takeBack = isBeingSaved('urgent-1');
    expect(takeBack?.()).toBe(true);
    void ask('save', 'save-2');
    expect(started).toEqual(['urgent-1']);
    const takeBackLater = isBeingSaved('urgent-1');
    expect(started).toEqual(['urgent-1', 'save-2']);
    expect(takeBackLater?.()).toBe(false);
    void ask('urgent', 'urgent-3');
    await finish('urgent-1');
    expect(started).toEqual(['urgent-1', 'save-2', 'urgent-3']);
  });
});

describe('when a client lets go of its database', () => {
  const gone = new Error('gone');

  test('refuses at once what still waits', async () => {
    const { ask, started, letGo } = openOrder();
    void ask('transaction', 'transaction-1');
    const waiting = Promise.allSettled([
      ask('transaction', 'transaction-2'),
      ask('save', 'save-3'),
      ask('bookkeeping', 'bookkeeping-4'),
      ask('urgent', 'urgent-5'),
    ]);
    letGo(gone);
    for (const answer of await waiting)
      expect(answer).toEqual({ status: 'rejected', reason: gone });
    expect(started).toEqual(['transaction-1']);
  });

  test('tells what runs, and nothing that comes later', async () => {
    const { ask, wasTold, letGo, finish } = openOrder();
    const running = ask('transaction', 'transaction-1');
    expect(wasTold('transaction-1')).toBeUndefined();
    letGo(gone);
    expect(wasTold('transaction-1')).toBe(gone);
    void ask('transaction', 'transaction-2');
    await finish('transaction-1');
    expect(await running).toBe('transaction-1');
    expect(wasTold('transaction-2')).toBeUndefined();
  });

  test('keeps later work behind the transaction that still runs', async () => {
    const { ask, started, letGo, finish } = openOrder();
    void ask('transaction', 'transaction-1');
    letGo(gone);
    void ask('save', 'save-2');
    expect(started).toEqual(['transaction-1']);
    await finish('transaction-1');
    expect(started).toEqual(['transaction-1', 'save-2']);
  });
});
