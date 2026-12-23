import { describe, expect, mock, test } from 'bun:test';
import {
  runOptimisticBegin,
  runOptimisticStop,
} from '@libs/game-matchmaking-client-ts/optimistic-commands';
import { opponentSearchId } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { flush } from 'solid-js';
import { createRaceHarness, searchRow } from './optimistic-search-fixture';

describe('optimistic Stop-then-Find reconciliation', () => {
  test('Stop then immediate Find waits for Stop and local sync without flickering or CHESS_ALREADY_LOOKING', async () => {
    const stopGate = Promise.withResolvers<void>();
    const findGate = Promise.withResolvers<void>();
    const h = createRaceHarness({
      initialSearch: searchRow('srv-initial', 'waiting'),
      gates: [stopGate, findGate],
    });
    const observed: Array<string | null> = [];
    try {
      const stopTask = runOptimisticStop(h.reads, h.commands);
      flush();
      observed.push(h.search()?.standing ?? null);

      const beginTask = h.begin('req-2', 'fixture/5+0');
      flush();
      observed.push(h.search()?.standing ?? null);

      stopGate.resolve();
      await stopTask;
      flush();
      observed.push(h.search()?.standing ?? null);

      findGate.resolve();
      await beginTask;
      h.syncLocal();
      observed.push(h.search()?.standing ?? null);

      expect(h.calls).toEqual([
        'stopFindingChessOpponent',
        'findChessOpponent',
      ]);
      expect(observed).toEqual([null, 'waiting', 'waiting', 'waiting']);
      expect(h.search()?.search_id).toBe(opponentSearchId('alice', 'req-2'));
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  });
});

describe('optimistic Find-Stop reconciliation', () => {
  test('rapid Find then Stop with reconciliation never flickers back to waiting while Stop cancels', async () => {
    const beginGate = Promise.withResolvers<void>();
    const stopGate = Promise.withResolvers<void>();
    const h = createRaceHarness({
      gates: [beginGate, stopGate],
      syncOnFind: true,
    });
    try {
      const beginTask = h.begin('req-10', 'fixture/5+0');
      flush();
      expect(h.search()?.standing).toBe('waiting');

      const stopTask = runOptimisticStop(h.reads, h.commands);
      flush();
      expect(h.search()).toBeNull();

      beginGate.resolve();
      await beginTask;
      flush();
      expect(h.search()).toBeNull();

      stopGate.resolve();
      await stopTask;
      flush();
      expect(h.calls).toEqual([
        'findChessOpponent',
        'stopFindingChessOpponent',
      ]);
      expect(h.search()?.standing).toBe('ended');
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  });
});

describe('optimistic Find-Stop-Find while first Find is in flight', () => {
  test('same clock reuses the in-flight search without CHESS_ALREADY_LOOKING', async () => {
    const beginGate = Promise.withResolvers<void>();
    const h = createRaceHarness({ gates: [beginGate] });
    try {
      const first = h.begin('req-20', 'fixture/5+0');
      flush();
      const stop = runOptimisticStop(h.reads, h.commands);
      flush();
      const second = h.begin('req-21', 'fixture/5+0');
      flush();
      expect(h.search()?.standing).toBe('waiting');

      beginGate.resolve();
      await Promise.all([first, stop, second]);
      h.syncLocal();
      expect(h.search()?.standing).toBe('waiting');
      expect(h.optimistic.search()).toBeNull();
      expect(h.calls).toEqual(['findChessOpponent']);
    } finally {
      h.dispose();
    }
  });

  test('different clock stops the first search before starting the new one', async () => {
    const firstGate = Promise.withResolvers<void>();
    const h = createRaceHarness({ gates: [firstGate] });
    try {
      const first = h.begin('req-tc-1', 'fixture/5+0');
      flush();
      const stop = runOptimisticStop(h.reads, h.commands);
      flush();
      const second = h.begin('req-tc-2', 'fixture/3+0');
      flush();
      expect(h.search()?.time_control).toBe('fixture/3+0');

      firstGate.resolve();
      await Promise.all([first, stop, second]);
      h.syncLocal();
      expect(h.calls).toEqual([
        'findChessOpponent',
        'stopFindingChessOpponent',
        'findChessOpponent',
      ]);
      expect(h.search()?.time_control).toBe('fixture/3+0');
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  });
});

test('changing only the stakes stops the first search and asks for the new one', async () => {
  const firstGate = Promise.withResolvers<void>();
  const h = createRaceHarness({ gates: [firstGate] });
  try {
    const first = h.begin('req-casual', 'fixture/5+0', 'casual');
    flush();
    expect(h.search()?.stakes).toBe('casual');
    const stop = runOptimisticStop(h.reads, h.commands);
    flush();
    const second = h.begin('req-rated', 'fixture/5+0', 'rated');
    flush();
    expect(h.search()?.stakes).toBe('rated');

    firstGate.resolve();
    await Promise.all([first, stop, second]);
    h.syncLocal();
    expect(h.calls).toEqual([
      'findChessOpponent',
      'stopFindingChessOpponent',
      'findChessOpponent',
    ]);
    expect(h.search()?.stakes).toBe('rated');
    expect(h.optimistic.search()).toBeNull();
  } finally {
    h.dispose();
  }
});

describe('optimistic superseded failure and immediate match handling', () => {
  test('failed Find superseded by Stop clears stale errors without sending a no-search Stop', async () => {
    const firstGate = Promise.withResolvers<void>();
    const clearError = mock(() => undefined);
    const h = createRaceHarness({
      gates: [firstGate],
      failFind: true,
      clearError,
    });
    try {
      const first = h.begin('req-fail-1', 'fixture/5+0');
      flush();
      const stop = runOptimisticStop(h.reads, h.commands);
      flush();

      firstGate.resolve();
      await Promise.all([first, stop]);
      flush();
      expect(h.calls).toEqual(['findChessOpponent']);
      expect(clearError).toHaveBeenCalledTimes(1);
      expect(h.search()).toBeNull();
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  });

  test('Stop queued behind an in-flight Find that already matched skips stopFindingChessOpponent', async () => {
    const firstGate = Promise.withResolvers<void>();
    const h = createRaceHarness({ gates: [firstGate], matchOnFind: true });
    try {
      const first = h.begin('req-match-1', 'fixture/5+0');
      flush();
      const stop = runOptimisticStop(h.reads, h.commands);
      flush();

      firstGate.resolve();
      await Promise.all([first, stop]);
      flush();
      expect(h.calls).toEqual(['findChessOpponent']);
      expect(h.game()?.id).toBe('matched-1');
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  });
});

describe('optimistic repeated start-stop storm', () => {
  test('repeated Find-Stop-Find-Stop-Find toggles settle cleanly without errors or flicker', async () => {
    const gates = [
      Promise.withResolvers<void>(),
      Promise.withResolvers<void>(),
    ];
    const h = createRaceHarness({ gates });
    try {
      const t1 = h.begin('storm-1', 'fixture/5+0');
      flush();
      const t2 = runOptimisticStop(h.reads, h.commands);
      flush();
      const t3 = h.begin('storm-2', 'fixture/5+0');
      flush();
      const t4 = runOptimisticStop(h.reads, h.commands);
      flush();
      expect(h.search()).toBeNull();

      for (const gate of gates) gate.resolve();
      await Promise.all([t1, t2, t3, t4]);
      flush();
      expect(h.search()?.standing).toBe('ended');

      const t5 = h.begin('storm-3', 'fixture/5+0');
      flush();
      expect(h.search()?.standing).toBe('waiting');
      await t5;
      h.syncLocal();
      expect(h.search()?.standing).toBe('waiting');
      expect(h.optimistic.search()).toBeNull();
      expect(h.calls).toEqual([
        'findChessOpponent',
        'stopFindingChessOpponent',
        'findChessOpponent',
      ]);
    } finally {
      h.dispose();
    }
  });
});

describe('search recovery before local sync', () => {
  test('a failed refresh restores the original search and lets the player retry Stop', async () => {
    const h = createRaceHarness({});
    try {
      await h.begin('slow-find', 'fixture/5+0');
      const initial = h.search();
      expect(initial?.standing).toBe('waiting');
      const stop = runOptimisticStop(h.reads, {
        ...h.commands,
        refresh: async () => {
          throw new Error('Connection lost');
        },
      });
      await expect(stop).rejects.toThrow('Connection lost');
      flush();
      expect(h.search()).toEqual(initial);
      await runOptimisticStop(h.reads, h.commands);
      flush();
      expect(h.search()?.standing).toBe('ended');
      expect(h.calls).toEqual([
        'findChessOpponent',
        'stopFindingChessOpponent',
      ]);
    } finally {
      h.dispose();
    }
  });

  test('a newer clock choice survives a failed Stop refresh', async () => {
    const h = createRaceHarness({});
    const refresh = Promise.withResolvers<void>();
    try {
      await h.begin('slow-find', 'fixture/5+0');
      const stop = runOptimisticStop(h.reads, {
        ...h.commands,
        refresh: () => refresh.promise,
      });
      const next = h.begin('next-find', 'fixture/3+0');
      refresh.reject(new Error('Connection lost'));
      await Promise.all([stop, next]);
      h.syncLocal();
      expect(h.search()?.time_control).toBe('fixture/3+0');
      expect(h.calls).toEqual([
        'findChessOpponent',
        'stopFindingChessOpponent',
        'findChessOpponent',
      ]);
    } finally {
      h.dispose();
    }
  });
});

describe('successful Stop with a failed follow-up refresh', () => {
  test('the stopped row stays hidden and a new Find can take its place', async () => {
    const h = createRaceHarness({
      initialSearch: searchRow('srv-initial', 'waiting'),
    });
    try {
      await expect(
        runOptimisticStop(h.reads, {
          ...h.commands,
          refresh: async () => {
            throw new Error('Refresh failed');
          },
        })
      ).rejects.toThrow('Refresh failed');
      flush();
      expect(h.reads.rawSearch()?.standing).toBe('waiting');
      expect(h.search()).toBeNull();

      await h.begin('new-find', 'fixture/3+0');
      h.syncLocal();
      expect(h.search()?.time_control).toBe('fixture/3+0');
      expect(h.search()?.search_id).toBe(opponentSearchId('alice', 'new-find'));
      expect(h.optimistic.search()).toBeNull();
      expect(h.calls).toEqual([
        'stopFindingChessOpponent',
        'findChessOpponent',
      ]);
    } finally {
      h.dispose();
    }
  });
});

test('a sustained burst of Find and Stop applies the last clock after 128 in-flight changes', async () => {
  const pending: Promise<void>[] = [];
  const h = createRaceHarness({
    syncOnFind: true,
    onSend(step) {
      if (step > 128) return;
      const clock = step === 128 ? 'fixture/10+5' : 'fixture/5+0';
      pending.push(
        step % 2
          ? runOptimisticStop(h.reads, h.commands)
          : h.begin(String(step), clock)
      );
    },
  });
  try {
    pending.push(h.begin('first', 'fixture/5+0'));
    for (let index = 0; index < 129; index++) await pending[index];
    h.syncLocal();
    expect(h.calls).toHaveLength(129);
    expect(h.search()?.time_control).toBe('fixture/10+5');
    expect(h.optimistic.search()).toBeNull();
  } finally {
    h.dispose();
  }
});

test('an older ended row cannot confirm Stop for a newer clock before its waiting row arrives', async () => {
  const h = createRaceHarness({
    initialSearch: searchRow('old-queue', 'ended', 'fixture/5+0'),
  });
  try {
    await h.begin('new-queue', 'fixture/3+0');
    const active = h.optimistic.searchSession.active;
    const sent: unknown[] = [];
    await runOptimisticStop(h.reads, {
      ...h.commands,
      refresh: async () => {},
      send: async (_mutation, args) => {
        sent.push(args);
      },
    });
    flush();
    expect(sent).toEqual([
      { searchId: active?.expectedSearchId, requestId: 'req-1' },
    ]);
    expect(h.search()?.standing).not.toBe('waiting');
  } finally {
    h.dispose();
  }
});

test('a delayed old queue cannot silently abandon the current clock on a failed switch', async () => {
  const h = createRaceHarness({
    initialSearch: searchRow('old-queue', 'ended', 'fixture/5+0'),
  });
  try {
    await h.begin('new-queue', 'fixture/3+0');
    const calls: string[] = [];
    await expect(
      runOptimisticBegin(
        h.reads,
        {
          ...h.commands,
          refresh: async () => {},
          send: async (mutation) => {
            calls.push(mutation.name);
            throw new Error('Disconnected');
          },
        },
        { requestId: 'switch', timeControl: 'fixture/10+5' }
      )
    ).rejects.toThrow('Disconnected');
    flush();
    expect(calls).toEqual(['stopFindingChessOpponent']);
    expect(h.search()?.time_control).toBe('fixture/3+0');
    expect(h.search()?.standing).toBe('waiting');
    await runOptimisticStop(h.reads, h.commands);
    h.syncLocal();
    expect(h.search()?.standing).toBe('ended');
  } finally {
    h.dispose();
  }
});

test('a withdrawn Find with a lost response cannot replace an immediate new Find', async () => {
  const committed = Promise.withResolvers<void>();
  const h = createRaceHarness({
    lostResponse: { committed: committed.resolve },
  });
  try {
    const first = h.begin('lost', 'fixture/5+0');
    await committed.promise;
    const stop = runOptimisticStop(h.reads, h.commands);
    const next = h.begin('next', 'fixture/5+0');
    await Promise.all([first, stop, next]);
    h.syncLocal();
    expect(h.calls).toEqual([
      'findChessOpponent',
      'stopFindingChessOpponent',
      'findChessOpponent',
    ]);
    expect(h.search()?.search_id).toBe(opponentSearchId('alice', 'next'));
    expect(h.optimistic.search()).toBeNull();
  } finally {
    h.dispose();
  }
});

test('a failed Find and withdrawal cannot satisfy a new Find on the same clock', async () => {
  const sent = Promise.withResolvers<void>();
  const firstResponse = Promise.withResolvers<void>();
  const h = createRaceHarness({
    gates: [firstResponse],
    onSend: () => sent.resolve(),
  });
  const withdrawPending = mock(async () => {}).mockRejectedValueOnce(
    new Error('Offline')
  );
  const commands = { ...h.commands, withdrawPending };
  try {
    const first = h.begin('first', 'fixture/5+0');
    await sent.promise;
    const stop = runOptimisticStop(h.reads, commands);
    const next = runOptimisticBegin(h.reads, commands, {
      requestId: 'next',
      timeControl: 'fixture/5+0',
    });
    firstResponse.reject(new Error('Find never reached the server'));
    await Promise.all([first, stop, next]);
    h.syncLocal();
    expect(h.calls).toEqual(['findChessOpponent', 'findChessOpponent']);
    expect(withdrawPending).toHaveBeenCalledTimes(2);
    expect(withdrawPending).toHaveBeenLastCalledWith(
      'first',
      opponentSearchId('alice', 'first')
    );
    expect(h.search()?.search_id).toBe(opponentSearchId('alice', 'next'));
    expect(h.optimistic.search()).toBeNull();
  } finally {
    h.dispose();
  }
});

test('refresh can confirm a waiting Find when both responses were lost', async () => {
  const committed = Promise.withResolvers<void>();
  const h = createRaceHarness({
    lostResponse: {
      committed: committed.resolve,
      beforeWithdrawal() {
        throw new Error('Offline');
      },
    },
  });
  try {
    const first = h.begin('first', 'fixture/5+0');
    await committed.promise;
    const stop = runOptimisticStop(h.reads, h.commands);
    const next = h.begin('next', 'fixture/5+0');
    await Promise.all([first, stop, next]);
    flush();
    expect(h.calls).toEqual(['findChessOpponent', 'stopFindingChessOpponent']);
    expect(h.search()?.search_id).toBe(opponentSearchId('alice', 'first'));
    expect(h.optimistic.search()).toBeNull();
  } finally {
    h.dispose();
  }
});
